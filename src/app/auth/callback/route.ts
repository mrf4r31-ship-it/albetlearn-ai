import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

function resolveRedirectOrigin(request: Request, fallbackOrigin: string): string {
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  if (forwardedHost && process.env.NODE_ENV !== "development") {
    return `${forwardedProto}://${forwardedHost}`;
  }
  return fallbackOrigin;
}

export async function GET(request: Request) {
  const { searchParams, origin: rawOrigin } = new URL(request.url);
  const origin = resolveRedirectOrigin(request, rawOrigin);
  const code = searchParams.get("code");
  const errorParam = searchParams.get("error");
  const errorDescription = searchParams.get("error_description");
  const nextRaw = searchParams.get("next") ?? "/";
  const safeNext =
    nextRaw.startsWith("/") && !nextRaw.startsWith("//") ? nextRaw : "/";

  if (errorParam) {
    const friendly = encodeURIComponent(
      errorDescription || "Proses masuk dibatalkan atau gagal. Silakan coba lagi."
    );
    return NextResponse.redirect(`${origin}/?auth_error=${friendly}`);
  }

  if (!code) {
    return NextResponse.redirect(
      `${origin}/?auth_error=${encodeURIComponent(
        "Kode autentikasi tidak ditemukan. Silakan ulangi proses masuk."
      )}`
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.redirect(
      `${origin}/?auth_error=${encodeURIComponent(
        "Layanan akun cloud belum aktif. Anda tetap bisa belajar penuh dalam Mode Tamu."
      )}`
    );
  }

  try {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return NextResponse.redirect(
        `${origin}/?auth_error=${encodeURIComponent(
          "Gagal memverifikasi sesi masuk. Silakan coba masuk kembali."
        )}`
      );
    }
    return NextResponse.redirect(`${origin}${safeNext}`);
  } catch {
    return NextResponse.redirect(
      `${origin}/?auth_error=${encodeURIComponent(
        "Terjadi gangguan saat memproses sesi login. Silakan coba kembali."
      )}`
    );
  }
}
