"use client";

export interface LiveScreenSnapshot {
  activeView: string;
  visibleHeading: string;
  selectedText?: string;
  visibleExcerpt: string;
  visibleActions: string[];
  capturedAt: number;
}

const IGNORED_SELECTORS = [
  '[data-testid="makima-companion-layer"]',
  '[data-testid="tutor-chat-sidebar"]',
  '[aria-label="Sidebar Tutor AI"]',
  "script",
  "style",
  "noscript",
  "svg",
  "canvas",
  "nav",
  'input[type="password"]',
].join(",");

function isElementVisible(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.hidden || el.getAttribute("aria-hidden") === "true") return false;
  const style = window.getComputedStyle(el);
  if (
    style.display === "none" ||
    style.visibility === "hidden" ||
    Number(style.opacity) === 0
  ) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function cleanSnippet(raw: string, maxLen: number): string {
  return raw
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

/**
 * Captures a privacy-safe live snapshot of whatever the user currently sees on screen
 * (active dialog, study workspace, quiz question + options, flashcard, micro-lesson, notes, upload status).
 * Explicitly excludes Makima's own overlay, Tutor sidebar, and password inputs.
 */
export function captureLiveScreenContext(
  fallbackView?: string
): LiveScreenSnapshot {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return {
      activeView: fallbackView || "AlbetLearn.ai",
      visibleHeading: "",
      visibleExcerpt: "",
      visibleActions: [],
      capturedAt: Date.now(),
    };
  }

  // 1. Capture highlighted text if user selected something on screen
  let selectedText = "";
  try {
    selectedText = cleanSnippet(window.getSelection()?.toString() ?? "", 600);
  } catch {}

  // 2. Prefer an active modal dialog if open, otherwise <main> or document.body
  const openDialogs = Array.from(
    document.querySelectorAll('[role="dialog"]')
  ).filter(
    (d) =>
      isElementVisible(d) &&
      !d.closest('[data-testid="makima-companion-layer"]') &&
      !d.closest('[data-testid="tutor-chat-sidebar"]')
  );
  const rootEl: Element =
    openDialogs[openDialogs.length - 1] ??
    document.querySelector("main") ??
    document.body;

  // 3. Extract visible headings
  const headingEls = Array.from(
    rootEl.querySelectorAll("h1, h2, h3")
  ).filter((el) => !el.closest(IGNORED_SELECTORS) && isElementVisible(el));
  const headings = headingEls
    .map((el) => cleanSnippet(el.textContent ?? "", 120))
    .filter(Boolean);
  const visibleHeading = headings[0] ?? "";

  // 4. Collect visible readable text blocks in viewport priority order
  const viewportH = window.innerHeight || 900;
  const textLines: string[] = [];
  const seenLines = new Set<string>();

  const candidateBlocks = Array.from(
    rootEl.querySelectorAll(
      "h1, h2, h3, h4, p, li, blockquote, pre, td, th, label, [role='alert'], [role='status'], button"
    )
  );

  for (const el of candidateBlocks) {
    if (el.closest(IGNORED_SELECTORS)) continue;
    if (!isElementVisible(el)) continue;

    // Skip elements far outside the current scroll viewport
    const rect = el.getBoundingClientRect();
    if (rect.bottom < -180 || rect.top > viewportH + 260) continue;

    // For buttons, only include substantial text (like quiz options A/B/C/D or status cards)
    if (el.tagName === "BUTTON") {
      const btnText = cleanSnippet(el.textContent ?? "", 200);
      if (btnText.length < 18) continue;
    }

    const txt = cleanSnippet(el.textContent ?? "", 340);
    if (txt.length < 3) continue;
    const key = txt.toLowerCase();
    if (seenLines.has(key)) continue;
    seenLines.add(key);
    textLines.push(txt);
    if (textLines.join("\n").length >= 2300) break;
  }

  // Also capture visible textarea/text input values (e.g. Blurting / Feynman / Paste / Solver)
  const inputs = Array.from(
    rootEl.querySelectorAll('textarea, input[type="text"], input[type="url"]')
  );
  for (const inp of inputs) {
    if (inp.closest(IGNORED_SELECTORS) || !isElementVisible(inp)) continue;
    const val =
      inp instanceof HTMLTextAreaElement || inp instanceof HTMLInputElement
        ? cleanSnippet(inp.value, 360)
        : "";
    if (val.length >= 4) {
      textLines.push(`[Input Pengguna]: ${val}`);
    }
  }

  // 5. Collect concise list of visible action buttons
  const actionLabels: string[] = [];
  const seenActions = new Set<string>();
  const buttons = Array.from(rootEl.querySelectorAll("button, a[href]"));
  for (const btn of buttons) {
    if (btn.closest(IGNORED_SELECTORS) || !isElementVisible(btn)) continue;
    const rect = btn.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > viewportH) continue;
    const label = cleanSnippet(
      btn.textContent || btn.getAttribute("aria-label") || "",
      40
    );
    if (label.length < 2 || label.length > 36) continue;
    const low = label.toLowerCase();
    if (seenActions.has(low)) continue;
    seenActions.add(low);
    actionLabels.push(label);
    if (actionLabels.length >= 12) break;
  }

  const activeView =
    openDialogs.length > 0
      ? `Dialog · ${visibleHeading || fallbackView || "Modal Aktif"}`
      : fallbackView || visibleHeading || "AlbetLearn.ai";

  return {
    activeView: cleanSnippet(activeView, 90),
    visibleHeading,
    selectedText: selectedText || undefined,
    visibleExcerpt: textLines.join("\n").slice(0, 2300),
    visibleActions: actionLabels,
    capturedAt: Date.now(),
  };
}
