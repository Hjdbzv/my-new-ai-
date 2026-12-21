import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy, PanelRightOpen } from "lucide-react";

interface MarkdownRendererProps {
  content: string;
  messageId: string;
  onOpenArtifact?: (payload: {
    title: string;
    language: string;
    code: string;
    messageId: string;
  }) => void;
}

function inferTitle(language: string, code: string): string {
  const firstLine = code.trim().split("\n")[0]?.trim() ?? "";
  const titleMatch = code.match(/<title>([^<]{1,48})<\/title>/i);
  if (titleMatch?.[1]) return titleMatch[1].trim();
  const fnMatch = firstLine.match(/(?:function|const|class|def)\s+([A-Za-z0-9_]+)/);
  if (fnMatch?.[1]) return fnMatch[1];
  const labelMap: Record<string, string> = {
    html: "HTML preview",
    svg: "SVG graphic",
    tsx: "React component",
    jsx: "React component",
    ts: "TypeScript snippet",
    js: "JavaScript snippet",
    python: "Python script",
    py: "Python script",
    css: "Stylesheet",
    json: "JSON data",
    sql: "SQL query",
    md: "Markdown document",
    markdown: "Markdown document",
    bash: "Shell commands",
    sh: "Shell commands",
  };
  return labelMap[language.toLowerCase()] ?? (language ? `${language.toUpperCase()} snippet` : "Code snippet");
}

function CodeBlock({
  language,
  code,
  messageId,
  onOpenArtifact,
}: {
  language: string;
  code: string;
  messageId: string;
  onOpenArtifact?: MarkdownRendererProps["onOpenArtifact"];
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard API unavailable
    }
  };

  const canOpenArtifact = Boolean(onOpenArtifact && code.trim().length > 0);
  const displayLang = language || "text";

  return (
    <div className="my-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900">
        <span className="font-code text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap shrink-0">
          {displayLang}
        </span>
        <div className="flex items-center gap-1">
          {canOpenArtifact && (
            <button
              type="button"
              onClick={() =>
                onOpenArtifact?.({
                  title: inferTitle(displayLang, code),
                  language: displayLang,
                  code,
                  messageId,
                })
              }
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <PanelRightOpen className="w-3.5 h-3.5" aria-hidden="true" />
              Open artifact
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                Copy
              </>
            )}
          </button>
        </div>
      </div>
      <pre className="p-4 overflow-x-auto text-[13px] leading-relaxed font-code text-slate-800 dark:text-slate-200">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownRenderer({
  content,
  messageId,
  onOpenArtifact,
}: MarkdownRendererProps) {
  return (
    <div className="font-editorial text-[16px] leading-[1.7] text-slate-800 dark:text-slate-200 space-y-3 max-w-none break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => (
            <h1 className="font-editorial text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 pt-3 pb-1">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="font-editorial text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 pt-3 pb-1">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="font-sans text-base font-semibold text-slate-900 dark:text-slate-100 pt-2">
              {children}
            </h3>
          ),
          p: ({ children }) => <p className="leading-[1.7]">{children}</p>,
          ul: ({ children }) => (
            <ul className="list-disc pl-6 space-y-1.5 marker:text-slate-400 dark:marker:text-slate-500">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-6 space-y-1.5 marker:text-slate-500 dark:marker:text-slate-400">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="pl-1">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="my-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-4 py-3 text-slate-700 dark:text-slate-300 italic">
              {children}
            </blockquote>
          ),
          hr: () => <hr className="my-5 border-slate-200 dark:border-slate-800" />,
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-700 dark:text-blue-400 underline underline-offset-2 hover:text-blue-800 dark:hover:text-blue-300"
            >
              {children}
            </a>
          ),
          table: ({ children }) => (
            <div className="my-4 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left font-sans text-sm border-collapse tabular-nums">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
              {children}
            </thead>
          ),
          th: ({ children }) => (
            <th className="px-3.5 py-2.5 font-semibold text-xs whitespace-nowrap">{children}</th>
          ),
          td: ({ children }) => (
            <td className="px-3.5 py-2.5 border-t border-slate-200/80 dark:border-slate-800/80 text-slate-700 dark:text-slate-300">
              {children}
            </td>
          ),
          code: ({ className, children, ...props }) => {
            const match = /language-([\w-]+)/.exec(className || "");
            const raw = String(children).replace(/\n$/, "");
            const isBlock = Boolean(match) || raw.includes("\n");
            if (isBlock) {
              return (
                <CodeBlock
                  language={match?.[1] ?? "text"}
                  code={raw}
                  messageId={messageId}
                  onOpenArtifact={onOpenArtifact}
                />
              );
            }
            return (
              <code
                {...props}
                className="font-code text-[0.875em] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800/90 text-slate-800 dark:text-slate-200 border border-slate-200/70 dark:border-slate-700/60"
              >
                {children}
              </code>
            );
          },
          pre: ({ children }) => <>{children}</>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
