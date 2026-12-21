import React, { useMemo, useState } from "react";
import { Check, Code2, Copy, Download, Eye, X } from "lucide-react";
import type { ArtifactItem } from "@/src/types/chat";

interface ArtifactPanelProps {
  artifacts: ArtifactItem[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
}

const EXT_MAP: Record<string, string> = {
  html: "html",
  htm: "html",
  svg: "svg",
  js: "js",
  javascript: "js",
  ts: "ts",
  typescript: "ts",
  tsx: "tsx",
  jsx: "jsx",
  css: "css",
  json: "json",
  python: "py",
  py: "py",
  sql: "sql",
  md: "md",
  markdown: "md",
  sh: "sh",
  bash: "sh",
  text: "txt",
};

function canPreview(language: string): "html" | "svg" | null {
  const lower = language.toLowerCase();
  if (lower === "html" || lower === "htm") return "html";
  if (lower === "svg") return "svg";
  return null;
}

function buildPreviewSrcDoc(kind: "html" | "svg", code: string): string {
  if (kind === "svg") {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:24px;display:flex;align-items:center;justify-content:center;min-height:100vh;box-sizing:border-box;background:#ffffff;font-family:system-ui,sans-serif;}svg{max-width:100%;height:auto;}</style></head><body>${code}</body></html>`;
  }
  if (/<!doctype html|<html[\s>]/i.test(code)) {
    return code;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:24px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#0f172a;background:#ffffff;line-height:1.5;}</style></head><body>${code}</body></html>`;
}

export function ArtifactPanel({
  artifacts,
  activeId,
  onSelect,
  onClose,
}: ArtifactPanelProps) {
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<"preview" | "code">("preview");

  const active = useMemo(
    () => artifacts.find((a) => a.id === activeId) ?? artifacts[artifacts.length - 1] ?? null,
    [artifacts, activeId]
  );

  if (!active) return null;

  const previewKind = canPreview(active.language);
  const effectiveTab = previewKind ? tab : "code";

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(active.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownload = () => {
    const ext = EXT_MAP[active.language.toLowerCase()] ?? "txt";
    const safeName =
      active.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "artifact";
    const blob = new Blob([active.code], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeName}.${ext}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <aside
      aria-label="Artifact panel"
      className="fixed inset-0 z-40 lg:static lg:z-auto w-full lg:w-[46%] lg:max-w-[660px] lg:min-w-[380px] h-full flex flex-col border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950"
    >
      <div className="flex items-center justify-between gap-3 px-4 h-14 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            {active.title}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-code truncate">
            {active.language} · {active.code.split("\n").length} lines
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            title="Copy code"
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {copied ? (
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            title="Download file"
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Download className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close panel"
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 shrink-0">
        {previewKind ? (
          <div className="inline-flex items-center gap-1 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setTab("preview")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                effectiveTab === "preview"
                  ? "bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              Preview
            </button>
            <button
              type="button"
              onClick={() => setTab("code")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                effectiveTab === "code"
                  ? "bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
              Code
            </button>
          </div>
        ) : (
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Source view
          </span>
        )}

        {artifacts.length > 1 && (
          <select
            aria-label="Select artifact"
            value={active.id}
            onChange={(e) => onSelect(e.target.value)}
            className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-slate-700 dark:text-slate-200 max-w-[200px] truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {artifacts.map((art, idx) => (
              <option key={art.id} value={art.id}>
                {idx + 1}. {art.title}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-auto bg-white dark:bg-slate-950">
        {effectiveTab === "preview" && previewKind ? (
          <div className="h-full flex flex-col">
            <div className="px-4 py-2 text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/30">
              Sandboxed preview · Isolated from your device and main workspace
            </div>
            <iframe
              title={active.title}
              srcDoc={buildPreviewSrcDoc(previewKind, active.code)}
              sandbox={previewKind === "html" ? "allow-scripts" : ""}
              className="flex-1 w-full bg-white border-0"
            />
          </div>
        ) : (
          <pre className="p-5 text-[13px] leading-relaxed font-code text-slate-800 dark:text-slate-200 overflow-x-auto whitespace-pre">
            <code>{active.code}</code>
          </pre>
        )}
      </div>
    </aside>
  );
}
