"use client";

import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, GitBranch } from "lucide-react";
import { useSettingsStore } from "@/store/useSettingsStore";

interface MermaidDiagramProps {
  chart: string;
}

export function MermaidDiagram({ chart }: MermaidDiagramProps) {
  const theme = useSettingsStore((s) => s.appearance.theme);
  const rawId = useId();
  const safeId = `albet-mermaid-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const containerRef = useRef<HTMLDivElement>(null);
  const bindFunctionsRef = useRef<((el: Element) => void) | null>(null);
  const [svgOutput, setSvgOutput] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  const trimmedChart = chart.trim();
  const isLight = theme === "light";

  useEffect(() => {
    let active = true;
    if (!trimmedChart) return;

    const renderDiagram = async () => {
      try {
        const mermaidMod = await import("mermaid");
        const mermaid = mermaidMod.default;

        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: "base",
          themeVariables: isLight
            ? {
                darkMode: false,
                background: "#ffffff",
                primaryColor: "#e8f0fe",
                primaryTextColor: "#0b1733",
                primaryBorderColor: "#0f2a6b",
                lineColor: "#2563eb",
                secondaryColor: "#f4f8ff",
                tertiaryColor: "#dce8fc",
                fontFamily:
                  'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
              }
            : {
                darkMode: true,
                background: "#060d1f",
                primaryColor: "#132347",
                primaryTextColor: "#f1f5f9",
                primaryBorderColor: "#38bdf8",
                lineColor: "#38bdf8",
                secondaryColor: "#0c1730",
                tertiaryColor: "#1b3160",
                noteBkgColor: "#0c1730",
                noteTextColor: "#f1f5f9",
                noteBorderColor: "#2e4d8a",
                fontFamily:
                  'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
              },
        });

        const uniqueId = `${safeId}-${isLight ? "light" : "dark"}`;
        const { svg, bindFunctions } = await mermaid.render(
          uniqueId,
          trimmedChart
        );
        if (!active) return;

        const safeSvg = svg
          .replace(/<script[\s\S]*?<\/script>/gi, "")
          .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
        bindFunctionsRef.current = bindFunctions ?? null;
        setSvgOutput(safeSvg);
        setRenderError(null);
      } catch (err) {
        if (!active) return;
        setSvgOutput(null);
        setRenderError(
          err instanceof Error
            ? err.message
            : "Sintaks diagram Mermaid tidak valid."
        );
      }
    };

    void renderDiagram();
    return () => {
      active = false;
    };
  }, [trimmedChart, isLight, safeId]);

  // Run Mermaid bindFunctions AFTER svgOutput has committed to containerRef in the DOM
  useEffect(() => {
    if (svgOutput && containerRef.current && bindFunctionsRef.current) {
      try {
        bindFunctionsRef.current(containerRef.current);
      } catch {
        // Ignore non-critical interactive binding failures
      }
    }
  }, [svgOutput]);

  if (renderError) {
    return (
      <div className="my-3 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-3.5 space-y-2">
        <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-[var(--status-warn)]">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>Fallback Teks Mermaid (Sintaks Perlu Diperbaiki)</span>
        </div>
        <pre className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 font-mono text-xs leading-relaxed text-[var(--text-secondary)]">
          {trimmedChart}
        </pre>
      </div>
    );
  }

  return (
    <div
      data-testid="mermaid-diagram"
      className="my-3 overflow-x-auto rounded-2xl border border-[var(--border-strong)] bg-[var(--surface-bg)] p-4"
    >
      <div className="mb-2 flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--highlight)]">
        <GitBranch className="h-3.5 w-3.5" />
        <span>Diagram Alur Mermaid</span>
      </div>
      {svgOutput ? (
        <div
          ref={containerRef}
          className="flex justify-center [&_svg]:max-w-full [&_svg]:h-auto"
          dangerouslySetInnerHTML={{ __html: svgOutput }}
        />
      ) : (
        <div className="py-6 text-center font-mono text-xs text-[var(--text-muted)]">
          Merender diagram Mermaid...
        </div>
      )}
    </div>
  );
}
