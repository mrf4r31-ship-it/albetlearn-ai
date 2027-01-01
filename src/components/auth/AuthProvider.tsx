"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { User } from "@supabase/supabase-js";
import {
  createSupabaseBrowserClient,
  isSupabaseBrowserConfigured,
} from "@/lib/supabase/client";
import {
  syncWithCloud,
  touchLocalUpdatedAt,
  type CloudSyncResult,
} from "@/lib/db/cloudSync";

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  provider: string;
}

export type SyncState = "idle" | "syncing" | "synced" | "offline" | "error";

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  supabaseConfigured: boolean;
  syncState: SyncState;
  syncMessage: string | null;
  lastSyncedAt: string | null;
  authNotice: string | null;
  clearAuthNotice: () => void;
  authModalOpen: boolean;
  authModalView: "login" | "set_password";
  openAuthModal: (view?: "login" | "set_password") => void;
  closeAuthModal: () => void;
  signInWithGoogle: () => Promise<{ error?: string }>;
  signInWithEmail: (email: string, password: string) => Promise<{ error?: string }>;
  signUpWithEmail: (
    email: string,
    password: string,
    fullName?: string
  ) => Promise<{ error?: string; message?: string }>;
  setAccountPassword: (password: string) => Promise<{ error?: string; message?: string }>;
  signOut: () => Promise<void>;
  syncNow: (direction?: "auto" | "push" | "pull") => Promise<CloudSyncResult>;
  notifyLocalChange: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function translateAuthError(raw?: string): string {
  if (!raw) return "Terjadi kesalahan autentikasi. Silakan coba lagi.";
  const msg = raw.toLowerCase();
  if (msg.includes("invalid login credentials")) {
    return "Email atau kata sandi salah. Periksa kembali data Anda.";
  }
  if (msg.includes("user already registered") || msg.includes("already exists")) {
    return "Email ini sudah terdaftar. Silakan masuk atau gunakan Google.";
  }
  if (msg.includes("password should be at least")) {
    return "Kata sandi minimal 6 karakter.";
  }
  if (msg.includes("email not confirmed")) {
    return "Email belum diverifikasi. Periksa kotak masuk email Anda.";
  }
  if (msg.includes("rate limit") || msg.includes("too many")) {
    return "Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.";
  }
  if (msg.includes("invalid email")) {
    return "Format alamat email tidak valid.";
  }
  return raw;
}

function extractProfile(user: User): UserProfile {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const fullName =
    (typeof meta.full_name === "string" && meta.full_name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    (user.email ? user.email.split("@")[0] : "Pengguna AlbetLearn");
  const avatarUrl =
    (typeof meta.avatar_url === "string" && meta.avatar_url) ||
    (typeof meta.picture === "string" && meta.picture) ||
    null;
  const provider =
    (typeof user.app_metadata?.provider === "string" &&
      user.app_metadata.provider) ||
    "email";

  return {
    id: user.id,
    email: user.email ?? "",
    fullName,
    avatarUrl,
    provider,
  };
}

async function upsertProfileRow(user: User) {
  const supabase = createSupabaseBrowserClient();
  if (!supabase) return;
  const profile = extractProfile(user);
  try {
    await supabase.from("profiles").upsert(
      {
        id: profile.id,
        email: profile.email,
        full_name: profile.fullName,
        avatar_url: profile.avatarUrl,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    );
  } catch {
    // Non-blocking: profile table may not exist yet in partial setups
  }
}

interface AuthProviderProps {
  children: ReactNode;
  onCloudPulled?: () => Promise<void>;
}

export function AuthProvider({ children, onCloudPulled }: AuthProviderProps) {
  const supabaseConfigured = isSupabaseBrowserConfigured();

  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(supabaseConfigured);
  const [syncState, setSyncState] = useState<SyncState>(
    supabaseConfigured ? "idle" : "offline"
  );
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalView, setAuthModalView] = useState<"login" | "set_password">(
    "login"
  );

  const pushTimerRef = useRef<number | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  const syncChainRef = useRef<Promise<CloudSyncResult> | null>(null);
  const onCloudPulledRef = useRef(onCloudPulled);
  useEffect(() => {
    onCloudPulledRef.current = onCloudPulled;
  }, [onCloudPulled]);
  useEffect(() => {
    currentUserIdRef.current = user?.id ?? null;
  }, [user]);

  // Capture friendly auth callback error from URL query param once on mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    const err = url.searchParams.get("auth_error");
    if (err) {
      queueMicrotask(() => setAuthNotice(err));
      url.searchParams.delete("auth_error");
      window.history.replaceState({}, "", url.pathname + url.search);
    }
  }, []);

  const runSync = useCallback(
    async (
      userId: string,
      direction: "auto" | "push" | "pull" = "auto"
    ): Promise<CloudSyncResult> => {
      // Serialize concurrent sync runs to prevent mid-import snapshot races wiping cloud data
      const prev = syncChainRef.current;
      const task = (async (): Promise<CloudSyncResult> => {
        if (prev) {
          try {
            await prev;
          } catch {
            // Continue after previous sync completes
          }
        }
        if (currentUserIdRef.current && currentUserIdRef.current !== userId) {
          return {
            status: "skipped",
            message: "Sesi akun berubah; sinkronisasi dibatalkan.",
          };
        }
        setSyncState("syncing");
        const result = await syncWithCloud(userId, { forceDirection: direction });
        if (result.status === "pulled") {
          setSyncState("synced");
          setLastSyncedAt(result.updatedAt ?? new Date().toISOString());
          setSyncMessage(result.message ?? null);
          if (onCloudPulledRef.current) {
            await onCloudPulledRef.current();
          }
        } else if (result.status === "pushed" || result.status === "up_to_date") {
          setSyncState("synced");
          setLastSyncedAt(result.updatedAt ?? new Date().toISOString());
          setSyncMessage(result.message ?? null);
        } else if (result.status === "skipped") {
          setSyncState("offline");
          setSyncMessage(result.message ?? null);
        } else {
          setSyncState("error");
          setSyncMessage(result.message ?? null);
        }
        return result;
      })();

      syncChainRef.current = task;
      try {
        return await task;
      } finally {
        if (syncChainRef.current === task) {
          syncChainRef.current = null;
        }
      }
    },
    []
  );

  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      return;
    }

    let mounted = true;

    supabase.auth
      .getUser()
      .then(async ({ data }) => {
        if (!mounted) return;
        const currentUser = data.user ?? null;
        setUser(currentUser);
        setLoading(false);
        if (currentUser) {
          await upsertProfileRow(currentUser);
          await runSync(currentUser.id, "auto");
        } else {
          setSyncState("offline");
        }
      })
      .catch(() => {
        if (!mounted) return;
        setLoading(false);
        setSyncState("offline");
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      setLoading(false);

      if (nextUser && (event === "SIGNED_IN" || event === "USER_UPDATED")) {
        setAuthModalOpen(false);
        void upsertProfileRow(nextUser).then(() => runSync(nextUser.id, "auto"));
      } else if (event === "SIGNED_OUT") {
        setSyncState("offline");
        setLastSyncedAt(null);
        setSyncMessage(null);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
      if (pushTimerRef.current) {
        window.clearTimeout(pushTimerRef.current);
      }
    };
  }, [runSync]);

  const profile = useMemo(() => (user ? extractProfile(user) : null), [user]);

  const openAuthModal = useCallback((view: "login" | "set_password" = "login") => {
    setAuthModalView(view);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      return {
        error:
          "Layanan login cloud belum aktif di server ini. Anda tetap bisa belajar penuh dalam Mode Tamu.",
      };
    }

    // Pre-check whether Google OAuth is enabled in Supabase Dashboard to prevent redirecting to a raw JSON 400 error page
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey =
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (supabaseUrl && supabaseAnonKey) {
      const precheckCtrl = new AbortController();
      const precheckTimer = window.setTimeout(() => precheckCtrl.abort(), 4000);
      try {
        const settingsRes = await fetch(
          `${supabaseUrl.replace(/\/$/, "")}/auth/v1/settings`,
          {
            headers: { apikey: supabaseAnonKey },
            signal: precheckCtrl.signal,
          }
        );
        if (settingsRes.ok) {
          const settings = (await settingsRes.json()) as {
            external?: { google?: boolean };
          };
          if (settings.external && settings.external.google === false) {
            return {
              error:
                "Login Google belum diaktifkan di Dashboard Supabase (Authentication → Providers → Google). Silakan gunakan Login / Daftar dengan Email & Password di bawah.",
            };
          }
        }
      } catch {
        // Proceed normally if pre-check is unreachable
      } finally {
        window.clearTimeout(precheckTimer);
      }
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (error) {
      return { error: translateAuthError(error.message) };
    }
    return {};
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      return {
        error:
          "Layanan login cloud belum aktif. Silakan lanjutkan dalam Mode Tamu (Offline).",
      };
    }
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) {
      return { error: translateAuthError(error.message) };
    }
    return {};
  }, []);

  const signUpWithEmail = useCallback(
    async (email: string, password: string, fullName?: string) => {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        return {
          error:
            "Layanan pendaftaran akun belum aktif. Anda dapat belajar penuh dalam Mode Tamu.",
        };
      }
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
          data: fullName?.trim() ? { full_name: fullName.trim() } : undefined,
        },
      });
      if (error) {
        return { error: translateAuthError(error.message) };
      }
      if (data.user && !data.session) {
        return {
          message:
            "Pendaftaran berhasil! Cek email Anda untuk mengonfirmasi akun sebelum masuk.",
        };
      }
      return { message: "Akun berhasil dibuat dan langsung masuk." };
    },
    []
  );

  const setAccountPassword = useCallback(async (password: string) => {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      return { error: "Layanan akun cloud tidak tersedia." };
    }
    if (password.length < 6) {
      return { error: "Kata sandi minimal 6 karakter." };
    }
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      return { error: translateAuthError(error.message) };
    }
    return {
      message:
        "Kata sandi berhasil disimpan. Kini Anda bisa masuk dengan Email + Password maupun Google.",
    };
  }, []);

  const signOut = useCallback(async () => {
    if (pushTimerRef.current) {
      window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    currentUserIdRef.current = null;
    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    setUser(null);
    setSyncState("offline");
  }, []);

  const syncNow = useCallback(
    async (direction: "auto" | "push" | "pull" = "auto") => {
      if (!user) {
        return {
          status: "skipped",
          message: "Masuk terlebih dahulu untuk menyinkronkan ke cloud.",
        } satisfies CloudSyncResult;
      }
      return runSync(user.id, direction);
    },
    [user, runSync]
  );

  const notifyLocalChange = useCallback(() => {
    touchLocalUpdatedAt();
    const uid = user?.id;
    if (!uid) return;
    if (pushTimerRef.current) {
      window.clearTimeout(pushTimerRef.current);
    }
    pushTimerRef.current = window.setTimeout(() => {
      pushTimerRef.current = null;
      if (currentUserIdRef.current === uid) {
        void runSync(uid, "push");
      }
    }, 1800);
  }, [user, runSync]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      loading,
      supabaseConfigured,
      syncState,
      syncMessage,
      lastSyncedAt,
      authNotice,
      clearAuthNotice: () => setAuthNotice(null),
      authModalOpen,
      authModalView,
      openAuthModal,
      closeAuthModal,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      setAccountPassword,
      signOut,
      syncNow,
      notifyLocalChange,
    }),
    [
      user,
      profile,
      loading,
      supabaseConfigured,
      syncState,
      syncMessage,
      lastSyncedAt,
      authNotice,
      authModalOpen,
      authModalView,
      openAuthModal,
      closeAuthModal,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      setAccountPassword,
      signOut,
      syncNow,
      notifyLocalChange,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
