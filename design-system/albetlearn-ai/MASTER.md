# Design System Master File — AlbetLearn AI

> Generated with `ui-ux-pro-max` (`nextlevelbuilder/ui-ux-pro-max-skill`) and harmonized with AlbetLearn.ai's Deep Navy / AI-Native UI identity.
> **LOGIC:** Check `design-system/albetlearn-ai/pages/<page>.md` first for page-specific overrides; otherwise follow this Master file.

---

## 1. Visual Direction & Style

- **Style:** Obsidian Bento + Clean Adventure Study RPG
- **Pattern:** Product Demo + Bento Features (Landing) + High-Density Focus App Shell with Mobile Floating Pill Dock (Workspace)
- **Mode Support:** Obsidian Bento (`obsidian`, Default) | Deep Navy (`dark`) | AMOLED (`amoled`) | Light Navy (`light`) | System (`system`)
- **Keywords:** Conversational AI tutor, adaptive learning, minimal chrome, streaming feedback, high-contrast study focus, offline-first
- **Anti-Patterns to Avoid:**
  - Heavy chrome or cluttered navigation bars
  - Slow or silent interaction feedback (always show immediate press/loading state)
  - Removing focus outlines without visible replacement
  - Icon-only buttons without `aria-label`
  - Conveying state by color alone (always pair with icon or text)
  - Emoji used as UI chrome icons (prefer Lucide SVG icons)

---

## 2. Color Tokens (WCAG AA 4.5:1+ Verified)

### Core Brand & Surface Tokens (`src/app/globals.css`)

| Role | Deep Navy (Dark) | AMOLED | Light Navy | CSS Variable |
|------|------------------|--------|------------|--------------|
| Background | `#060d1f` | `#020612` | `#f4f8ff` | `--surface-bg` |
| Panel / Card | `#0c1730` | `#070e20` | `#ffffff` | `--surface-panel` |
| Elevated Surface | `#132347` | `#0d1936` | `#edf3fe` | `--surface-elevated` |
| Hover Surface | `#1b3160` | `#14264f` | `#e1ebfc` | `--surface-hover` |
| Primary Text | `#f1f5f9` | `#f8fafc` | `#0b1733` | `--text-primary` |
| Secondary Text | `#cbd5e1` | `#cbd5e1` | `#334a75` | `--text-secondary` |
| Muted Text | `#94a3b8` | `#94a3b8` | `#475d87` | `--text-muted` |
| Primary CTA | `#2563eb` | `#2563eb` | `#2563eb` | `--accent-bg` |
| On Primary | `#f8fafc` | `#ffffff` | `#ffffff` | `--accent-fg` |
| Highlight / Cyan Accent | `#38bdf8` | `#38bdf8` | `#0284c7` | `--highlight` |
| Focus Ring | `#38bdf8` | `#38bdf8` | `#2563eb` | `--focus-ring` |
| Status OK | `#22c55e` | `#4ade80` | `#15803d` | `--status-ok` |
| Status Warn | `#f59e0b` | `#fbbf24` | `#b45309` | `--status-warn` |
| Status Destructive | `#ef4444` | `#f87171` | `#dc2626` | `--status-danger` |

### AI-Native Accent Extension (from `ui-ux-pro-max` tokens)
- AI Accent Purple: `#7C3AED` (`--color-primary`) / `#A78BFA` (`--color-secondary`) for AI tutor / studio highlights
- AI Interactive Cyan: `#0891B2` (`--color-accent`)

---

## 3. Typography & Spacing

- **Font Stack:** Inter / System UI sans (`--font-sans`), Monospace tabular figures (`--font-mono`, `font-variant-numeric: tabular-nums` for XP, timers, streaks, percentages, scores)
- **Base Scale:** `sm` 14px / `md` 16px (default) / `lg` 18px via `data-text-size`
- **Line Height:** `1.5–1.7` for body copy & study notes; `text-wrap: balance` on headings
- **Line Length:** `60–75ch` max width for reading prose and notes
- **Spacing Scale:** 4px / 8px incremental grid; min 8px gap between interactive targets

---

## 4. Accessibility & Interaction Rules (Priority 1–3)

1. **Skip Navigation:** Provide a keyboard-accessible "Lewati ke konten utama" skip link targeting `#main-content`.
2. **Visible Focus Rings (`:focus-visible`):** Global 2px solid `--focus-ring` with 2px offset on all interactive elements (buttons, links, inputs, tabs, sliders, modal controls). Never `outline: none` without a visible ring.
3. **Reduced Motion:** Respect both `@media (prefers-reduced-motion: reduce)` AND `html[data-reduced-motion="true"]`.
4. **Touch & Pointer Ergonomics:**
   - `cursor: pointer` on enabled interactive buttons/clickable controls
   - `touch-action: manipulation` on buttons and links (eliminates 300ms mobile tap delay)
   - Minimum 44×44px comfortable touch targets on primary mobile actions and bottom nav items
   - Safe-area bottom padding (`env(safe-area-inset-bottom)`) on fixed mobile navigation
5. **Semantic Landmarks & ARIA:**
   - Single `<main id="main-content">` landmark with `tabIndex={-1}` for skip-link focus
   - Accessible `aria-label` on all icon-only buttons; `aria-hidden="true"` on decorative icons beside visible labels
   - `aria-expanded` / `aria-controls` on accordions, dropdowns, and disclosure toggles
   - `aria-live="polite"` on toast notifications and dynamic status updates

---

## 5. Pre-Delivery Checklist

- [x] No emojis as UI chrome icons (use Lucide SVG icons)
- [x] `cursor-pointer` and `touch-action: manipulation` on interactive controls
- [x] Smooth hover/focus transitions (150–250ms) respecting `prefers-reduced-motion`
- [x] Dark & Light mode contrast ≥ 4.5:1 for normal text
- [x] Global `:focus-visible` ring visible on all keyboard-navigable controls
- [x] Skip-to-main-content link and clean semantic landmarks (`header`, `nav`, `main`)
- [x] `tabular-nums` on dynamic numeric badges (XP, streak, timer, mastery %)
- [x] Responsive across 375px, 768px, 1024px, and 1440px without horizontal overflow
