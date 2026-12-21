import React from "react";
import { SlidersHorizontal, X } from "lucide-react";
import type { RolePreset } from "@/src/types/chat";

interface InstructionsPanelProps {
  open: boolean;
  onClose: () => void;
  rolePreset: RolePreset;
  onChangeRolePreset: (preset: RolePreset) => void;
  customInstructions: string;
  onChangeCustomInstructions: (text: string) => void;
}

const PRESETS: Array<{ id: RolePreset; label: string; description: string }> = [
  {
    id: "general",
    label: "General",
    description: "Balanced assistant for writing, research, planning, and everyday coding.",
  },
  {
    id: "tutor",
    label: "Tutor",
    description: "Explains step-by-step with plain analogies and helpful check-in questions.",
  },
  {
    id: "editor",
    label: "Editor",
    description: "Tightens drafts for clarity, tone, and structure while keeping your voice.",
  },
  {
    id: "reviewer",
    label: "Code reviewer",
    description: "Reviews code for bugs, edge cases, readability, and defensive security.",
  },
];

export function InstructionsPanel({
  open,
  onClose,
  rolePreset,
  onChangeRolePreset,
  customInstructions,
  onChangeCustomInstructions,
}: InstructionsPanelProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="instructions-panel-title"
    >
      <div
        className="w-full max-w-md h-full flex flex-col bg-white dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <SlidersHorizontal
              className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0"
              aria-hidden="true"
            />
            <h2
              id="instructions-panel-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
            >
              Custom instructions
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close instructions panel"
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-7">
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Assistant mode
            </h3>
            <div className="space-y-2">
              {PRESETS.map((preset) => {
                const active = rolePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onChangeRolePreset(preset.id)}
                    className={`w-full text-left p-3.5 rounded-xl border transition-colors ${
                      active
                        ? "border-blue-700 dark:border-blue-500 bg-blue-50/60 dark:bg-blue-950/30"
                        : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900"
                    }`}
                  >
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {preset.label}
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="custom-instructions-input"
                className="text-sm font-semibold text-slate-900 dark:text-slate-100"
              >
                Personal preferences
              </label>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {customInstructions.length} / 600
              </span>
            </div>
            <textarea
              id="custom-instructions-input"
              rows={5}
              maxLength={600}
              value={customInstructions}
              onChange={(e) => onChangeCustomInstructions(e.target.value)}
              placeholder="Example: Prefer Python examples, keep explanations beginner-friendly, and reply with bullet summaries."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900 px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
            />
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Saved locally in your browser. Permanent safety boundaries always take priority.
              </p>
              {customInstructions.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => onChangeCustomInstructions("")}
                  className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
                >
                  Clear
                </button>
              )}
            </div>
          </section>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 shrink-0 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 hover:bg-slate-800 dark:hover:bg-white transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
