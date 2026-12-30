import { NextResponse } from "next/server";
import { z } from "zod";

export const maxDuration = 30;

const UrlIngestSchema = z.object({
  url: z.string().trim().url("Format URL tidak valid."),
});

function isPrivateIpOrHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host === "::" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.startsWith("127.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    host.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
    host.startsWith("fe80:") ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.startsWith("::ffff:")
  ) {
    return true;
  }
  return false;
}

function isSafePublicUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }
    if (parsed.username || parsed.password) return false;
    if (isPrivateIpOrHost(parsed.hostname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchPublicWithSafeRedirects(
  initialUrl: string,
  headers: Record<string, string>,
  timeoutMs = 12_000,
  maxHops = 4
): Promise<Response> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= maxHops; hop++) {
    if (!isSafePublicUrl(currentUrl)) {
      throw new Error("Tautan lokal atau privat tidak diizinkan.");
    }
    const res = await fetch(currentUrl, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (
      res.status >= 300 &&
      res.status < 400 &&
      res.headers.get("location")
    ) {
      const nextUrl = new URL(res.headers.get("location")!, currentUrl).toString();
      currentUrl = nextUrl;
      continue;
    }
    return res;
  }
  throw new Error("Terlalu banyak redirect pada tautan tersebut.");
}

function extractYoutubeId(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    if (host === "youtu.be") {
      const id = u.pathname.replace(/^\//, "").split("/")[0];
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === "youtube.com" || host === "m.youtube.com") {
      const v = u.searchParams.get("v");
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = u.pathname.split("/").filter(Boolean);
      if (
        (parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live") &&
        parts[1] &&
        /^[a-zA-Z0-9_-]{11}$/.test(parts[1])
      ) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchYoutubeTranscript(videoId: string): Promise<{
  title: string;
  text: string;
}> {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const res = await fetch(watchUrl, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
    },
    signal: AbortSignal.timeout(12_000),
  });

  if (!res.ok) {
    throw new Error("Halaman video YouTube tidak dapat diakses saat ini.");
  }

  const html = await res.text();
  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  const rawTitle = titleMatch
    ? decodeHtmlEntities(titleMatch[1].replace(/\s*-\s*YouTube\s*$/i, ""))
    : `Video YouTube (${videoId})`;

  // Look for captionTracks inside ytInitialPlayerResponse
  const tracksMatch = html.match(/"captionTracks"\s*:\s*(\[[\s\S]*?\])\s*,\s*"/);
  if (!tracksMatch) {
    throw new Error(
      `Video "${rawTitle}" tidak menyediakan subtitle/transkrip publik. Salin transkrip dari YouTube lalu tempel di tab "Paste Teks".`
    );
  }

  let tracks: { baseUrl?: string; languageCode?: string }[] = [];
  try {
    tracks = JSON.parse(tracksMatch[1]) as {
      baseUrl?: string;
      languageCode?: string;
    }[];
  } catch {
    throw new Error(
      `Transkrip video "${rawTitle}" tidak dapat diparsing otomatis. Silakan tempel transkrip di tab "Paste Teks".`
    );
  }

  const preferred =
    tracks.find((t) => t.languageCode?.startsWith("id")) ??
    tracks.find((t) => t.languageCode?.startsWith("en")) ??
    tracks[0];

  if (!preferred?.baseUrl || !isSafePublicUrl(preferred.baseUrl)) {
    throw new Error(
      `Subtitle video "${rawTitle}" tidak tersedia. Gunakan tab "Paste Teks" untuk menempel transkripnya.`
    );
  }

  const captionRes = await fetch(preferred.baseUrl, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!captionRes.ok) {
    throw new Error("Gagal mengunduh teks subtitle dari YouTube.");
  }

  const xml = await captionRes.text();
  const segments: string[] = [];
  const regex = /<text[^>]*>([\s\S]*?)<\/text>/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    const line = decodeHtmlEntities(match[1].replace(/<[^>]+>/g, " "));
    if (line) segments.push(line);
  }

  const combined = segments.join(" ").replace(/\s+/g, " ").trim();
  if (combined.length < 40) {
    throw new Error(
      `Teks subtitle untuk "${rawTitle}" terlalu pendek atau kosong.`
    );
  }

  return {
    title: rawTitle,
    text: combined.slice(0, 45_000),
  };
}

async function fetchWebArticle(url: string): Promise<{
  title: string;
  text: string;
}> {
  const res = await fetchPublicWithSafeRedirects(
    url,
    {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
    },
    12_000
  );

  if (!res.ok) {
    throw new Error(
      `Halaman web tidak dapat dibuka (HTTP ${res.status}). Pastikan tautan bersifat publik.`
    );
  }

  const contentType = res.headers.get("content-type") ?? "";
  if (
    !contentType.includes("text/html") &&
    !contentType.includes("text/plain") &&
    !contentType.includes("application/xhtml")
  ) {
    throw new Error(
      "Tautan ini bukan halaman artikel teks/HTML. Jika ini file PDF, unduh lalu unggah di tab File Dokumen."
    );
  }

  const html = (await res.text()).slice(0, 600_000);
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? decodeHtmlEntities(titleMatch[1]).slice(0, 120)
    : new URL(url).hostname;

  // Prefer <article> or <main> content if available
  const mainMatch =
    html.match(/<article[^>]*>([\s\S]*?)<\/article>/i) ??
    html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  const targetHtml = mainMatch ? mainMatch[1] : html;

  const cleaned = targetHtml
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
    .replace(/<aside[\s\S]*?<\/aside>/gi, " ")
    .replace(/<\/(p|h1|h2|h3|h4|li|div|section|br)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  const text = cleaned
    .split("\n")
    .map((line) => decodeHtmlEntities(line))
    .filter((line) => line.length >= 2)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (text.length < 80) {
    throw new Error(
      "Teks artikel tidak cukup panjang atau halaman memerlukan login/JavaScript penuh. Salin teksnya lalu gunakan tab Paste Teks."
    );
  }

  return {
    title,
    text: text.slice(0, 45_000),
  };
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = UrlIngestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "Masukkan tautan YouTube atau artikel web yang valid (diawali https://).",
        },
        { status: 400 }
      );
    }

    const { url } = parsed.data;
    if (!isSafePublicUrl(url)) {
      return NextResponse.json(
        { error: "Tautan lokal atau privat tidak diizinkan." },
        { status: 400 }
      );
    }

    const ytId = extractYoutubeId(url);
    if (ytId) {
      const result = await fetchYoutubeTranscript(ytId);
      return NextResponse.json({
        kind: "youtube",
        title: result.title,
        text: result.text,
        charCount: result.text.length,
      });
    }

    const article = await fetchWebArticle(url);
    return NextResponse.json({
      kind: "article",
      title: article.title,
      text: article.text,
      charCount: article.text.length,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Gagal mengambil materi dari tautan tersebut.",
      },
      { status: 422 }
    );
  }
}
