import type { StateStorage } from "zustand/middleware";

const memoryFallback = new Map<string, string>();

/**
 * Cross-device safe StateStorage adapter for Zustand persist.
 * Never throws in Safari Private Browsing, restricted mobile WebViews
 * (Instagram/TikTok/WhatsApp in-app browsers), or when storage quota is full.
 */
export const safeBrowserStorage: StateStorage = {
  getItem: (name: string): string | null => {
    if (typeof window === "undefined") return null;
    try {
      const val = window.localStorage.getItem(name);
      if (val !== null) return val;
    } catch {
      // Storage blocked -> fall back to in-memory map
    }
    return memoryFallback.get(name) ?? null;
  },
  setItem: (name: string, value: string): void => {
    memoryFallback.set(name, value);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(name, value);
    } catch {
      // Storage quota exceeded or blocked in private/WebView mode
    }
  },
  removeItem: (name: string): void => {
    memoryFallback.delete(name);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(name);
    } catch {
      // Non-fatal
    }
  },
};
