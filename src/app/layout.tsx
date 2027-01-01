import type { Metadata, Viewport } from "next";
import { APP_INFO } from "@/lib/appInfo";
import "./globals.css";

function resolveMetadataBase(): URL {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (siteUrl) {
    try {
      return new URL(siteUrl.startsWith("http") ? siteUrl : `https://${siteUrl}`);
    } catch {
      // fall through
    }
  }
  const prodHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prodHost) return new URL(`https://${prodHost}`);
  const vercelHost = process.env.VERCEL_URL?.trim();
  if (vercelHost) return new URL(`https://${vercelHost}`);
  return new URL("http://localhost:3000");
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  applicationName: APP_INFO.name,
  authors: [
    { name: APP_INFO.developer, url: APP_INFO.instagram.url },
    { name: APP_INFO.developer, url: APP_INFO.tiktok.url },
  ],
  creator: APP_INFO.developer,
  publisher: APP_INFO.developer,
  title: {
    default: "AlbetLearn.ai — Adaptive Offline-First Learning",
    template: "%s · AlbetLearn.ai",
  },
  description:
    "Aplikasi web belajar adaptif berbasis AI (offline-first) dengan Knowledge Graph FIRe, Active Recall FSRS, Interleaved Quiz, Feynman Voice & Fast-Recall Cram H-1.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "AlbetLearn.ai",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/icons/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#060608" },
    { media: "(prefers-color-scheme: light)", color: "#f4f8ff" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="id"
      data-theme="obsidian"
      data-text-size="md"
      data-reduced-motion="false"
      className="h-full antialiased"
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col bg-[var(--surface-bg)] text-[var(--text-primary)] font-sans selection:bg-[var(--accent-bg)] selection:text-[var(--accent-fg)]">
        {children}
      </body>
    </html>
  );
}
