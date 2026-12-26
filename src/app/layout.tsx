import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  applicationName: "AlbetLearn.ai",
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
    { media: "(prefers-color-scheme: dark)", color: "#0c0c0e" },
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="id"
      data-theme="dark"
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
