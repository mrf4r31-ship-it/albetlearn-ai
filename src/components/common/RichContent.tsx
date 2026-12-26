"use client";

import { useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { Check, Copy } from "lucide-react";

export type ClozeRenderMode = "none" | "hide" | "reveal";

interface RichContentProps {
  content: string;
  className?: string;
  clozeMode?: ClozeRenderMode;
}

function extractTextFromChildren(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractTextFromChildren).join("");
  }
  if (node && typeof node === "object" && "props" in node) {
    const props = (node as { props?: { children?: ReactNode } }).props;
    return extractTextFromChildren(props?.children);
  }
  return "";
}

function CodeBlockPre({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const text = extractTextFromChildren(children).trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="group relative my-2.5 overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--surface-bg)]">
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label="Salin kode"
        className="absolute right-2 top-2 z-10 inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] px-2 py-1 font-mono text-[10px] font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
      >
        {copied ? (
          <>
            <Check className="h-3 w-3 text-[#22c55e]" />
            <span>Tersalin</span>
          </>
        ) : (
          <>
            <Copy className="h-3 w-3" />
            <span>Salin</span>
          </>
        )}
      </button>
      <pre className="overflow-x-auto p-3.5 pr-16 font-mono text-xs leading-relaxed text-[var(--text-primary)]">
        {children}
      </pre>
    </div>
  );
}

/**
 * Transforms Cloze Deletion syntax `{{answer}}` cleanly into readable markdown tokens
 * before rendering through ReactMarkdown + KaTeX + syntax highlighting.
 */
function preprocessCloze(content: string, mode: ClozeRenderMode): string {
  if (mode === "none" || !content.includes("{{")) return content;
  if (mode === "hide") {
    return content.replace(/\{\{([^}]+)\}\}/g, "`[ ... ]`");
  }
  return content.replace(/\{\{([^}]+)\}\}/g, "**` $1 `**");
}

export function hasClozeSyntax(text: string): boolean {
  return /\{\{[^}]+\}\}/.test(text);
}

export function extractClozeAnswers(text: string): string[] {
  const matches: string[] = [];
  const regex = /\{\{([^}]+)\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    matches.push(match[1].trim());
  }
  return matches;
}

export function RichContent({
  content,
  className = "",
  clozeMode = "none",
}: RichContentProps) {
  const processed = preprocessCloze(content || "", clozeMode);

  return (
    <div className={`albet-markdown ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkMath]}
        rehypePlugins={[rehypeKatex, rehypeHighlight]}
        components={{
          pre: ({ children }) => <CodeBlockPre>{children}</CodeBlockPre>,
          code: ({ className: codeClass, children, ...props }) => {
            const isBlock = Boolean(codeClass && /language-|hljs/.test(codeClass));
            if (isBlock) {
              return (
                <code className={`${codeClass ?? ""} font-mono text-xs`} {...props}>
                  {children}
                </code>
              );
            }
            return (
              <code
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-1.5 py-0.5 font-mono text-[0.88em] font-semibold text-[var(--text-primary)]"
                {...props}
              >
                {children}
              </code>
            );
          },
          p: ({ children }) => (
            <p className="mb-2 last:mb-0 leading-relaxed">{children}</p>
          ),
          ul: ({ children }) => (
            <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>
          ),
          blockquote: ({ children }) => (
            <blockquote className="my-2 border-l-2 border-[var(--border-strong)] pl-3 italic text-[var(--text-secondary)]">
              {children}
            </blockquote>
          ),
          strong: ({ children }) => (
            <strong className="font-bold text-[var(--text-primary)]">
              {children}
            </strong>
          ),
        }}
      >
        {processed}
      </ReactMarkdown>
    </div>
  );
}
