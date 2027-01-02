"use client";

import { useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { Check, Copy } from "lucide-react";
import { MermaidDiagram } from "@/components/common/MermaidDiagram";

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
            <Check className="h-3 w-3 text-[var(--status-ok)]" />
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

interface MarkdownBlock {
  type: "markdown" | "table";
  raw: string;
  headers?: string[];
  rows?: string[][];
}

function splitMarkdownWithTables(input: string): MarkdownBlock[] {
  const lines = input.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let buffer: string[] = [];

  const flushBuffer = () => {
    if (buffer.length > 0) {
      blocks.push({ type: "markdown", raw: buffer.join("\n") });
      buffer = [];
    }
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const next = lines[i + 1];
    const isTableHeader =
      line.includes("|") &&
      typeof next === "string" &&
      /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(next);

    if (isTableHeader) {
      flushBuffer();
      const parseRow = (rowStr: string) =>
        rowStr
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((cell) => cell.trim());

      const headers = parseRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
        rows.push(parseRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: "table", raw: "", headers, rows });
      continue;
    }

    buffer.push(line);
    i += 1;
  }

  flushBuffer();
  return blocks;
}

/**
 * Supports lightweight `<u>text</u>` formatting safely without raw HTML injection
 * by converting `<u>...</u>` into a styled inline marker before markdown rendering,
 * or keeping plain readable text inside markdown.
 */
function preprocessUnderline(content: string): string {
  return content.replace(/<u>([\s\S]*?)<\/u>/gi, "++$1++");
}

function renderUnderlineInline(text: string): ReactNode {
  if (!text.includes("++")) return text;
  const parts = text.split(/(\+\+[^+]+\+\+)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("++") && part.endsWith("++") && part.length > 4) {
      return (
        <span
          key={idx}
          className="underline decoration-[var(--highlight)] decoration-2 underline-offset-4"
        >
          {part.slice(2, -2)}
        </span>
      );
    }
    return part;
  });
}

function enhanceUnderlineChildren(children: ReactNode): ReactNode {
  if (typeof children === "string") {
    return renderUnderlineInline(children);
  }
  if (Array.isArray(children)) {
    return children.map((child, idx) =>
      typeof child === "string" ? (
        <span key={idx}>{renderUnderlineInline(child)}</span>
      ) : (
        child
      )
    );
  }
  return children;
}

export function RichContent({
  content,
  className = "",
  clozeMode = "none",
}: RichContentProps) {
  const processed = preprocessUnderline(
    preprocessCloze(content || "", clozeMode)
  );
  const blocks = splitMarkdownWithTables(processed);

  const renderMarkdownChunk = (md: string, key: number) => (
    <ReactMarkdown
      key={key}
      remarkPlugins={[remarkMath]}
      rehypePlugins={[rehypeKatex, rehypeHighlight]}
      components={{
        pre: ({ children }) => {
          const codeEl = Array.isArray(children) ? children[0] : children;
          if (
            codeEl &&
            typeof codeEl === "object" &&
            "props" in codeEl
          ) {
            const props = (
              codeEl as {
                props?: { className?: string; children?: ReactNode };
              }
            ).props;
            if (props?.className && /\blanguage-mermaid\b/i.test(props.className)) {
              const chartText = extractTextFromChildren(props.children).trim();
              if (chartText) {
                return <MermaidDiagram chart={chartText} />;
              }
            }
          }
          return <CodeBlockPre>{children}</CodeBlockPre>;
        },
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
        h1: ({ children }) => (
          <h1 className="mt-4 mb-2 text-lg font-extrabold tracking-tight text-[var(--text-primary)] first:mt-0">
            {enhanceUnderlineChildren(children)}
          </h1>
        ),
        h2: ({ children }) => (
          <h2 className="mt-4 mb-2 border-b border-[var(--border-subtle)] pb-1 text-base font-bold tracking-tight text-[var(--text-primary)] first:mt-0">
            {enhanceUnderlineChildren(children)}
          </h2>
        ),
        h3: ({ children }) => (
          <h3 className="mt-3 mb-1.5 text-sm font-bold text-[var(--highlight)] first:mt-0">
            {enhanceUnderlineChildren(children)}
          </h3>
        ),
        p: ({ children }) => (
          <p className="mb-2 last:mb-0 leading-relaxed">
            {enhanceUnderlineChildren(children)}
          </p>
        ),
        ul: ({ children }) => (
          <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>
        ),
        ol: ({ children }) => (
          <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>
        ),
        li: ({ children }) => <li>{enhanceUnderlineChildren(children)}</li>,
        blockquote: ({ children }) => {
          const plain = extractTextFromChildren(children).trim();
          const isInti = /^inti\s*:/i.test(plain);
          return (
            <blockquote
              className={`my-2.5 rounded-r-xl border-l-3 px-3.5 py-2.5 ${
                isInti
                  ? "border-[var(--highlight)] bg-[var(--accent-soft)] text-[var(--text-primary)] not-italic"
                  : "border-[var(--border-strong)] bg-[var(--surface-elevated)]/60 italic text-[var(--text-secondary)]"
              }`}
            >
              {children}
            </blockquote>
          );
        },
        strong: ({ children }) => (
          <strong className="font-bold text-[var(--text-primary)]">
            {enhanceUnderlineChildren(children)}
          </strong>
        ),
      }}
    >
      {md}
    </ReactMarkdown>
  );

  return (
    <div className={`albet-markdown min-w-0 max-w-full break-words ${className}`}>
      {blocks.map((block, idx) => {
        if (block.type === "table" && block.headers) {
          return (
            <div
              key={idx}
              className="my-3 overflow-x-auto rounded-xl border border-[var(--border-subtle)]"
            >
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-[var(--surface-elevated)] text-[var(--text-primary)]">
                  <tr>
                    {block.headers.map((h, hIdx) => (
                      <th
                        key={hIdx}
                        className="border-b border-[var(--border-subtle)] px-3 py-2 font-bold"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] bg-[var(--surface-bg)]">
                  {(block.rows ?? []).map((row, rIdx) => (
                    <tr key={rIdx}>
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className="px-3 py-2 text-[var(--text-secondary)]"
                        >
                          {renderUnderlineInline(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return renderMarkdownChunk(block.raw, idx);
      })}
    </div>
  );
}
