"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  BrainCircuit,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  User as UserIcon,
  WifiOff,
  X,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { useSettingsStore } from "@/store/useSettingsStore";

function GoogleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.38-.95 2.55-2.03 3.33v2.77h3.28c1.92-1.77 3.03-4.38 3.03-7.48 0-.55-.05-1.08-.14-1.6h-.23z"
      />
      <path
        fill="currentColor"
        fillOpacity="0.8"
        d="M12.17 22c2.75 0 5.06-.91 6.75-2.46l-3.28-2.77c-.91.61-2.07.98-3.47.98-2.67 0-4.93-1.8-5.74-4.23H3.04v2.86C4.72 19.72 8.17 22 12.17 22z"
      />
      <path
        fill="currentColor"
        fillOpacity="0.6"
        d="M6.43 13.52A5.95 5.95 0 0 1 6.1 11.5c0-.7.12-1.38.33-2.02V6.62H3.04A9.97 9.97 0 0 0 2 11.5c0 1.61.39 3.13 1.04 4.88l3.39-2.86z"
      />
      <path
        fill="currentColor"
        fillOpacity="0.9"
        d="M12.17 5.25c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.22 2.2 14.92 1 12.17 1 8.17 1 4.72 3.28 3.04 6.62l3.39 2.86c.81-2.43 3.07-4.23 5.74-4.23z"
      />
    </svg>
  );
}

export function AuthModal() {
  const {
    authModalOpen,
    authModalView,
    closeAuthModal,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    setAccountPassword,
    supabaseConfigured,
  } = useAuth();
  const reducedMotion = useSettingsStore((s) => s.appearance.reducedMotion);

  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!authModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeAuthModal();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [authModalOpen, closeAuthModal]);

  const handleClose = () => {
    setBusy(false);
    setErrorMsg(null);
    setSuccessMsg(null);
    setPassword("");
    setConfirmPassword("");
    closeAuthModal();
  };

  const handleGoogle = async () => {
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await signInWithGoogle();
      if (res.error) {
        setErrorMsg(res.error);
        setBusy(false);
      } else {
        // Safety unlock if browser blocked/cancelled OAuth navigation
        window.setTimeout(() => setBusy(false), 6000);
      }
    } catch {
      setErrorMsg("Gagal memulai login Google. Silakan coba lagi.");
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg("Masukkan email dan kata sandi terlebih dahulu.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "signin") {
        const res = await signInWithEmail(email, password);
        if (res.error) setErrorMsg(res.error);
      } else {
        const res = await signUpWithEmail(email, password, fullName);
        if (res.error) setErrorMsg(res.error);
        else if (res.message) setSuccessMsg(res.message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSetPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (password.length < 6) {
      setErrorMsg("Kata sandi minimal 6 karakter.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg("Konfirmasi kata sandi tidak cocok.");
      return;
    }

    setBusy(true);
    try {
      const res = await setAccountPassword(password);
      if (res.error) setErrorMsg(res.error);
      else if (res.message) {
        setSuccessMsg(res.message);
        setPassword("");
        setConfirmPassword("");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {authModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            authModalView === "set_password"
              ? "Atur Kata Sandi Akun"
              : "Masuk ke AlbetLearn.ai"
          }
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.15 }}
            onClick={handleClose}
            className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
          />

          <motion.div
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
            transition={{ duration: reducedMotion ? 0 : 0.16 }}
            className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--surface-panel)] p-5 shadow-2xl sm:p-6"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-strong)] bg-[var(--accent-bg)] text-[var(--accent-fg)]">
                  {authModalView === "set_password" ? (
                    <KeyRound className="h-5 w-5" />
                  ) : (
                    <BrainCircuit className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <h2 className="text-base font-bold tracking-tight text-[var(--text-primary)]">
                    {authModalView === "set_password"
                      ? "Atur Kata Sandi Akun"
                      : "Masuk ke AlbetLearn.ai"}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {authModalView === "set_password"
                      ? "Tambahkan kata sandi agar akun Google juga bisa masuk lewat Email."
                      : "Sinkronkan progres lintas perangkat & nikmati kuota AI 40/hari."}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleClose}
                aria-label="Tutup dialog akun"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-bg)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {authModalView === "set_password" ? (
              <form
                onSubmit={(e) => void handleSetPasswordSubmit(e)}
                className="mt-5 space-y-3"
              >
                <label className="block">
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">
                    Kata Sandi Baru
                  </span>
                  <div className="relative mt-1">
                    <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimal 6 karakter"
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] py-2 pl-9 pr-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                    />
                  </div>
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">
                    Konfirmasi Kata Sandi
                  </span>
                  <div className="relative mt-1">
                    <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Ulangi kata sandi"
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] py-2 pl-9 pr-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent-bg)] focus:outline-none"
                    />
                  </div>
                </label>

                {errorMsg && (
                  <div className="flex items-start gap-2 rounded-xl border border-[var(--status-danger)] bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--text-primary)]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-danger)]" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {successMsg && (
                  <div className="flex items-start gap-2 rounded-xl border border-[var(--status-ok)] bg-[var(--status-ok-soft)] p-3 text-xs text-[var(--text-primary)]">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-ok)]" />
                    <span>{successMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-2.5 text-xs font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>Simpan Kata Sandi</span>
                </button>
              </form>
            ) : (
              <div className="mt-5 space-y-4">
                {!supabaseConfigured && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-3 text-xs text-[var(--text-secondary)]">
                    Sinkronisasi akun cloud belum diaktifkan pada instance ini.
                    Anda dapat langsung belajar offline penuh dalam{" "}
                    <strong className="text-[var(--text-primary)]">
                      Mode Tamu
                    </strong>
                    .
                  </div>
                )}

                {/* Primary Google OAuth CTA */}
                <button
                  type="button"
                  disabled={busy || !supabaseConfigured}
                  onClick={() => void handleGoogle()}
                  className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-[var(--accent-bg)] bg-[var(--accent-bg)] px-4 py-3 text-sm font-bold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-45"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <GoogleIcon />
                  )}
                  <span>Lanjutkan dengan Google</span>
                </button>

                {/* Divider */}
                <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                  <div className="h-px flex-1 bg-[var(--border-subtle)]" />
                  <span className="font-mono uppercase tracking-wider">atau</span>
                  <div className="h-px flex-1 bg-[var(--border-subtle)]" />
                </div>

                {/* Compact Email + Password Form */}
                <form
                  onSubmit={(e) => void handleEmailSubmit(e)}
                  className="space-y-2.5"
                >
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMode("signin");
                        setErrorMsg(null);
                        setSuccessMsg(null);
                      }}
                      className={`rounded-lg py-1.5 text-xs font-bold transition-colors ${
                        mode === "signin"
                          ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      Masuk
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode("signup");
                        setErrorMsg(null);
                        setSuccessMsg(null);
                      }}
                      className={`rounded-lg py-1.5 text-xs font-bold transition-colors ${
                        mode === "signup"
                          ? "bg-[var(--accent-bg)] text-[var(--accent-fg)]"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      Daftar
                    </button>
                  </div>

                  {mode === "signup" && (
                    <div className="relative">
                      <UserIcon className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
                      <input
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Nama lengkap (opsional)"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] py-2 pl-9 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-bg)] focus:outline-none"
                      />
                    </div>
                  )}

                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email Anda"
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] py-2 pl-9 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-bg)] focus:outline-none"
                    />
                  </div>

                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Kata sandi (min. 6 karakter)"
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-bg)] py-2 pl-9 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-bg)] focus:outline-none"
                    />
                  </div>

                  {errorMsg && (
                    <div className="flex items-start gap-2 rounded-xl border border-[var(--status-danger)] bg-[var(--status-danger-soft)] p-3 text-xs text-[var(--text-primary)]">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-danger)]" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  {successMsg && (
                    <div className="flex items-start gap-2 rounded-xl border border-[var(--status-ok)] bg-[var(--status-ok-soft)] p-3 text-xs text-[var(--text-primary)]">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-ok)]" />
                      <span>{successMsg}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy || !supabaseConfigured}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] px-4 py-2.5 text-xs font-bold text-[var(--text-primary)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-45"
                  >
                    {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>
                      {mode === "signin"
                        ? "Masuk dengan Email"
                        : "Daftar Akun Baru"}
                    </span>
                  </button>
                </form>

                {/* Guest Mode Button */}
                <button
                  type="button"
                  onClick={handleClose}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-transparent px-4 py-2.5 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <WifiOff className="h-3.5 w-3.5" />
                  <span>Lanjut sebagai Tamu (Offline)</span>
                </button>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
