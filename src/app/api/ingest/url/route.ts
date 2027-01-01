import { NextResponse } from "next/server";
import { z } from "zod";

export const maxDuration = 30;

const MAX_REMOTE_PDF_BYTES = 7 * 1024 * 1024; // 7 MB safe limit for client-side PDF parsing
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const UrlIngestSchema = z.object({
  url: z.string().trim().url("Format URL tidak valid."),
});

type ExtractedSourceKind =
  | "youtube"
  | "google_doc"
  | "google_slides"
  | "google_sheets"
  | "wikipedia"
  | "github"
  | "arxiv"
  | "raw_file"
  | "remote_pdf"
  | "article";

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
  maxHops = 5
): Promise<{ res: Response; finalUrl: string }> {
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
      currentUrl = new URL(res.headers.get("location")!, currentUrl).toString();
      continue;
    }
    return { res, finalUrl: currentUrl };
  }
  throw new Error("Terlalu banyak redirect pada tautan tersebut.");
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/\s+/g, " ")
    .trim();
}

function extractReadableHtml(html: string, fallbackTitle: string): {
  title: string;
  text: string;
} {
  const ogTitle = html.match(
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
  );
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = decodeHtmlEntities(
    (ogTitle?.[1] ?? titleMatch?.[1] ?? fallbackTitle).slice(0, 140)
  );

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
    .replace(/<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl, inner) => {
      const prefix = "#".repeat(Number(lvl));
      return `\n${prefix} ${inner}\n`;
    })
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "\n- $1\n")
    .replace(/<\/(p|h4|h5|h6|div|section|tr|br|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  const text = cleaned
    .split("\n")
    .map((line) => decodeHtmlEntities(line))
    .filter((line) => line.length >= 2)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { title, text };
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

async function fetchYoutubeTranscript(videoId: string): Promise<{
  kind: ExtractedSourceKind;
  title: string;
  text: string;
  note?: string;
}> {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const res = await fetch(watchUrl, {
    headers: {
      "User-Agent": USER_AGENT,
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

  const tracksMatch = html.match(/"captionTracks"\s*:\s*(\[[\s\S]*?\])\s*,\s*"/);
  if (tracksMatch) {
    try {
      const tracks = JSON.parse(tracksMatch[1]) as {
        baseUrl?: string;
        languageCode?: string;
      }[];
      const preferred =
        tracks.find((t) => t.languageCode?.startsWith("id")) ??
        tracks.find((t) => t.languageCode?.startsWith("en")) ??
        tracks[0];

      if (preferred?.baseUrl && isSafePublicUrl(preferred.baseUrl)) {
        const captionRes = await fetch(preferred.baseUrl, {
          signal: AbortSignal.timeout(10_000),
        });
        if (captionRes.ok) {
          const xml = await captionRes.text();
          const segments: string[] = [];
          const regex = /<text[^>]*>([\s\S]*?)<\/text>/g;
          let match: RegExpExecArray | null;
          while ((match = regex.exec(xml)) !== null) {
            const line = decodeHtmlEntities(match[1].replace(/<[^>]+>/g, " "));
            if (line) segments.push(line);
          }
          const combined = segments.join(" ").replace(/\s+/g, " ").trim();
          if (combined.length >= 40) {
            return {
              kind: "youtube",
              title: rawTitle,
              text: combined.slice(0, 45_000),
            };
          }
        }
      }
    } catch {
      // Fall through to description fallback below
    }
  }

  // Fallback: extract shortDescription from ytInitialPlayerResponse if informative
  const descMatch = html.match(/"shortDescription"\s*:\s*"((?:\\.|[^"\\])*)"/);
  if (descMatch?.[1]) {
    try {
      const description = JSON.parse(`"${descMatch[1]}"`) as string;
      const cleanedDesc = description.replace(/\s+\n/g, "\n").trim();
      if (cleanedDesc.length >= 160) {
        return {
          kind: "youtube",
          title: rawTitle,
          text: `# ${rawTitle}\n\n[Ringkasan & Deskripsi Video YouTube]\n${cleanedDesc}`.slice(
            0,
            45_000
          ),
          note: "Subtitle publik tidak aktif — mengambil materi dari deskripsi lengkap & chapter video.",
        };
      }
    } catch {
      // Ignore parse error
    }
  }

  throw new Error(
    `Video "${rawTitle}" tidak menyediakan subtitle publik. Salin transkrip dari YouTube lalu tempel di tab "Teks" (klik Rapikan Teks).`
  );
}

async function tryFetchGoogleWorkspace(rawUrl: string): Promise<{
  kind: ExtractedSourceKind;
  title: string;
  text: string;
} | null> {
  const u = new URL(rawUrl);
  if (u.hostname !== "docs.google.com") return null;

  const docMatch = u.pathname.match(/^\/document(?:\/u\/\d+)?\/d\/([a-zA-Z0-9_-]+)/);
  if (docMatch) {
    const exportUrl = `https://docs.google.com/document/d/${docMatch[1]}/export?format=txt`;
    const { res } = await fetchPublicWithSafeRedirects(exportUrl, {
      "User-Agent": USER_AGENT,
    });
    if (!res.ok) {
      throw new Error(
        "Google Docs tidak dapat diakses. Ubah akses berbagi menjadi 'Siapa saja yang memiliki link dapat melihat'."
      );
    }
    const text = (await res.text()).replace(/\r\n/g, "\n").trim();
    if (text.length < 25 || /^<!doctype html/i.test(text)) {
      throw new Error(
        "Google Docs ini bersifat privat. Buka akses publik ('Viewer') atau salin isinya ke tab Teks."
      );
    }
    const firstLine = text.split("\n").find((l) => l.trim().length > 2)?.trim();
    return {
      kind: "google_doc",
      title: (firstLine || "Google Docs").slice(0, 100),
      text: text.slice(0, 45_000),
    };
  }

  const slidesMatch = u.pathname.match(/^\/presentation(?:\/u\/\d+)?\/d\/([a-zA-Z0-9_-]+)/);
  if (slidesMatch) {
    const exportUrl = `https://docs.google.com/presentation/d/${slidesMatch[1]}/export/txt`;
    const { res } = await fetchPublicWithSafeRedirects(exportUrl, {
      "User-Agent": USER_AGENT,
    });
    if (!res.ok) {
      throw new Error(
        "Google Slides tidak dapat diakses. Pastikan izin berbagi publik aktif."
      );
    }
    const text = (await res.text()).replace(/\r\n/g, "\n").trim();
    if (text.length < 25 || /^<!doctype html/i.test(text)) {
      throw new Error(
        "Google Slides ini memerlukan login. Ubah akses publik atau unduh sebagai .PPTX/.PDF."
      );
    }
    const firstLine = text.split("\n").find((l) => l.trim().length > 2)?.trim();
    return {
      kind: "google_slides",
      title: (firstLine || "Google Slides").slice(0, 100),
      text: text.slice(0, 45_000),
    };
  }

  const sheetsMatch = u.pathname.match(/^\/spreadsheets(?:\/u\/\d+)?\/d\/([a-zA-Z0-9_-]+)/);
  if (sheetsMatch) {
    const exportUrl = `https://docs.google.com/spreadsheets/d/${sheetsMatch[1]}/export?format=csv`;
    const { res } = await fetchPublicWithSafeRedirects(exportUrl, {
      "User-Agent": USER_AGENT,
    });
    if (!res.ok) {
      throw new Error(
        "Google Sheets tidak dapat diakses. Pastikan izin berbagi publik aktif."
      );
    }
    const csv = (await res.text()).replace(/\r\n/g, "\n").trim();
    if (csv.length < 20 || /^<!doctype html/i.test(csv)) {
      throw new Error(
        "Google Sheets ini memerlukan login. Ubah izin berbagi atau ekspor ke .CSV/.XLSX."
      );
    }
    const formatted = csv
      .split("\n")
      .slice(0, 220)
      .map((line) => line.replace(/","/g, " | ").replace(/^"|"$/g, ""))
      .join("\n");
    return {
      kind: "google_sheets",
      title: "Google Sheets",
      text: `[Data Google Sheets]\n${formatted}`.slice(0, 45_000),
    };
  }

  return null;
}

async function tryFetchWikipedia(rawUrl: string): Promise<{
  kind: ExtractedSourceKind;
  title: string;
  text: string;
} | null> {
  const u = new URL(rawUrl);
  const wikiHostMatch = u.hostname.match(/^([a-z-]+)\.(?:m\.)?wikipedia\.org$/i);
  if (!wikiHostMatch || !u.pathname.startsWith("/wiki/")) return null;

  const lang = wikiHostMatch[1].toLowerCase();
  const pageTitle = decodeURIComponent(u.pathname.replace(/^\/wiki\//, "").split("#")[0]);
  if (!pageTitle) return null;

  const apiUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&titles=${encodeURIComponent(
    pageTitle
  )}`;
  const { res } = await fetchPublicWithSafeRedirects(apiUrl, {
    "User-Agent": USER_AGENT,
    Accept: "application/json",
  });
  if (!res.ok) return null;

  const data = (await res.json()) as {
    query?: { pages?: Record<string, { title?: string; extract?: string }> };
  };
  const pages = data.query?.pages ? Object.values(data.query.pages) : [];
  const first = pages[0];
  if (!first?.extract || first.extract.trim().length < 60) return null;

  return {
    kind: "wikipedia",
    title: first.title || pageTitle.replace(/_/g, " "),
    text: first.extract.trim().slice(0, 45_000),
  };
}

async function tryFetchGithub(rawUrl: string): Promise<{
  kind: ExtractedSourceKind;
  title: string;
  text: string;
} | null> {
  const u = new URL(rawUrl);
  const host = u.hostname.replace(/^www\./, "").toLowerCase();
  if (host !== "github.com") return null;

  const parts = u.pathname.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const [owner, repo, mode, branch, ...rest] = parts;

  // Specific file URL: github.com/owner/repo/blob/branch/path
  if (mode === "blob" && branch && rest.length > 0) {
    const rawFileUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${rest.join(
      "/"
    )}`;
    const { res } = await fetchPublicWithSafeRedirects(rawFileUrl, {
      "User-Agent": USER_AGENT,
    });
    if (res.ok) {
      const content = (await res.text()).trim();
      if (content.length >= 20) {
        const fileName = rest[rest.length - 1];
        return {
          kind: "github",
          title: `${owner}/${repo} — ${fileName}`,
          text: `[GitHub: ${owner}/${repo}/${rest.join("/")}]\n\n${content}`.slice(
            0,
            45_000
          ),
        };
      }
    }
  }

  // Repo root: try README.md on main then master
  if (parts.length === 2 || (mode === "tree" && branch)) {
    const branchesToTry = branch ? [branch] : ["main", "master"];
    for (const br of branchesToTry) {
      const readmeUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${br}/README.md`;
      try {
        const { res } = await fetchPublicWithSafeRedirects(
          readmeUrl,
          { "User-Agent": USER_AGENT },
          8_000
        );
        if (res.ok) {
          const text = (await res.text()).trim();
          if (text.length >= 40) {
            return {
              kind: "github",
              title: `${owner}/${repo} (README)`,
              text: text.slice(0, 45_000),
            };
          }
        }
      } catch {
        // Try next branch
      }
    }
  }

  return null;
}

async function tryFetchArxiv(rawUrl: string): Promise<{
  kind: ExtractedSourceKind;
  title: string;
  text: string;
} | null> {
  const u = new URL(rawUrl);
  if (!/(^|\.)arxiv\.org$/i.test(u.hostname)) return null;
  const match = u.pathname.match(/^\/(?:abs|html|pdf)\/([0-9]+\.[0-9]+(?:v\d+)?)/i);
  if (!match) return null;

  const paperId = match[1];
  // Try HTML full-text first if not explicitly /pdf/
  if (!u.pathname.startsWith("/pdf/")) {
    try {
      const { res } = await fetchPublicWithSafeRedirects(
        `https://arxiv.org/html/${paperId}`,
        { "User-Agent": USER_AGENT },
        10_000
      );
      if (res.ok && (res.headers.get("content-type") ?? "").includes("text/html")) {
        const html = (await res.text()).slice(0, 550_000);
        const extracted = extractReadableHtml(html, `arXiv:${paperId}`);
        if (extracted.text.length >= 300) {
          return {
            kind: "arxiv",
            title: extracted.title,
            text: extracted.text.slice(0, 45_000),
          };
        }
      }
    } catch {
      // Fallback to abstract page
    }
  }

  const { res } = await fetchPublicWithSafeRedirects(
    `https://arxiv.org/abs/${paperId}`,
    { "User-Agent": USER_AGENT },
    10_000
  );
  if (!res.ok) return null;
  const absHtml = await res.text();
  const extracted = extractReadableHtml(absHtml, `arXiv:${paperId}`);
  if (extracted.text.length >= 80) {
    return {
      kind: "arxiv",
      title: extracted.title,
      text: extracted.text.slice(0, 45_000),
    };
  }
  return null;
}

async function tryJinaReaderFallback(url: string): Promise<string | null> {
  try {
    const readerUrl = `https://r.jina.ai/${url}`;
    const res = await fetch(readerUrl, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/plain",
      },
      signal: AbortSignal.timeout(9_000),
    });
    if (!res.ok) return null;
    const text = (await res.text()).trim();
    if (text.length >= 120) {
      return text.slice(0, 45_000);
    }
  } catch {
    // Non-fatal fallback
  }
  return null;
}

async function fetchGenericUrl(url: string): Promise<
  | {
      kind: "remote_pdf";
      title: string;
      fileName: string;
      base64DataUrl: string;
      sizeBytes: number;
    }
  | {
      kind: ExtractedSourceKind;
      title: string;
      text: string;
      note?: string;
    }
> {
  const { res, finalUrl } = await fetchPublicWithSafeRedirects(
    url,
    {
      "User-Agent": USER_AGENT,
      Accept:
        "text/html,application/xhtml+xml,text/plain,text/markdown,application/pdf,text/csv,application/json;q=0.9,*/*;q=0.5",
    },
    12_000
  );

  if (!res.ok) {
    // Some sites block direct fetch (403/401/429); try Jina reader for public web articles
    if (res.status === 403 || res.status === 429) {
      const readerText = await tryJinaReaderFallback(url);
      if (readerText) {
        const titleLine = readerText
          .split("\n")
          .find((l) => l.startsWith("Title:"))
          ?.replace(/^Title:\s*/i, "")
          .trim();
        return {
          kind: "article",
          title: (titleLine || new URL(url).hostname).slice(0, 120),
          text: readerText,
          note: "Diekstrak via Web Reader untuk halaman dinamis.",
        };
      }
    }
    throw new Error(
      `Halaman web tidak dapat dibuka (HTTP ${res.status}). Pastikan tautan bersifat publik.`
    );
  }

  const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
  const parsedFinal = new URL(finalUrl);
  const pathBase =
    decodeURIComponent(parsedFinal.pathname.split("/").filter(Boolean).pop() || "") ||
    parsedFinal.hostname;

  // Direct remote PDF URL!
  if (
    contentType.includes("application/pdf") ||
    parsedFinal.pathname.toLowerCase().endsWith(".pdf")
  ) {
    const contentLen = Number(res.headers.get("content-length") ?? "0");
    if (contentLen > MAX_REMOTE_PDF_BYTES) {
      throw new Error(
        "Ukuran PDF dari tautan melebihi 7 MB. Unduh PDF tersebut lalu unggah lewat tab File (mendukung pemilih bab & halaman)."
      );
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > MAX_REMOTE_PDF_BYTES) {
      throw new Error(
        "Ukuran PDF dari tautan melebihi 7 MB. Unduh PDF tersebut lalu unggah lewat tab File."
      );
    }
    const fileName = pathBase.toLowerCase().endsWith(".pdf")
      ? pathBase
      : `${pathBase.slice(0, 60)}.pdf`;
    return {
      kind: "remote_pdf",
      title: fileName.replace(/\.pdf$/i, ""),
      fileName,
      base64DataUrl: `data:application/pdf;base64,${buf.toString("base64")}`,
      sizeBytes: buf.byteLength,
    };
  }

  // Direct plain text / markdown / csv / json / xml / subtitle
  if (
    contentType.includes("text/plain") ||
    contentType.includes("text/markdown") ||
    contentType.includes("text/csv") ||
    contentType.includes("application/json") ||
    contentType.includes("text/vtt") ||
    contentType.includes("xml")
  ) {
    const rawText = (await res.text()).trim();
    if (rawText.length < 25) {
      throw new Error("Tautan teks tersebut kosong atau terlalu pendek.");
    }
    return {
      kind: "raw_file",
      title: pathBase.slice(0, 120),
      text: rawText.slice(0, 45_000),
    };
  }

  if (
    !contentType.includes("text/html") &&
    !contentType.includes("application/xhtml")
  ) {
    throw new Error(
      `Tipe tautan (${contentType.split(";")[0] || "biner"}) belum didukung langsung. Unduh filenya lalu unggah di tab File.`
    );
  }

  const html = (await res.text()).slice(0, 650_000);
  const extracted = extractReadableHtml(html, parsedFinal.hostname);

  // If page is JS-rendered (Notion, Medium, SPA docs) and static HTML is sparse, use reader fallback
  if (extracted.text.length < 160) {
    const readerText = await tryJinaReaderFallback(finalUrl);
    if (readerText) {
      return {
        kind: "article",
        title: extracted.title || parsedFinal.hostname,
        text: readerText,
        note: "Diekstrak via Web Reader untuk halaman dinamis (SPA/Notion).",
      };
    }
    throw new Error(
      "Teks halaman terlalu pendek atau memerlukan login. Salin teksnya lalu tempel di tab Teks."
    );
  }

  return {
    kind: "article",
    title: extracted.title,
    text: extracted.text.slice(0, 45_000),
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
            "Masukkan tautan valid yang diawali https://.",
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

    // 1. YouTube
    const ytId = extractYoutubeId(url);
    if (ytId) {
      const result = await fetchYoutubeTranscript(ytId);
      return NextResponse.json({
        ...result,
        charCount: result.text.length,
      });
    }

    // 2. Google Docs / Slides / Sheets
    const gdoc = await tryFetchGoogleWorkspace(url);
    if (gdoc) {
      return NextResponse.json({
        ...gdoc,
        charCount: gdoc.text.length,
      });
    }

    // 3. Wikipedia
    const wiki = await tryFetchWikipedia(url);
    if (wiki) {
      return NextResponse.json({
        ...wiki,
        charCount: wiki.text.length,
      });
    }

    // 4. GitHub
    const gh = await tryFetchGithub(url);
    if (gh) {
      return NextResponse.json({
        ...gh,
        charCount: gh.text.length,
      });
    }

    // 5. ArXiv
    const arxiv = await tryFetchArxiv(url);
    if (arxiv) {
      return NextResponse.json({
        ...arxiv,
        charCount: arxiv.text.length,
      });
    }

    // 6. Remote PDF, Raw Text/MD/CSV/JSON, or Generic Web Article (incl. Notion/Medium fallback)
    const generic = await fetchGenericUrl(url);
    if (generic.kind === "remote_pdf") {
      return NextResponse.json(generic);
    }

    return NextResponse.json({
      ...generic,
      charCount: generic.text.length,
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
