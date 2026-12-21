import React from "react";
import { ShieldCheck, X } from "lucide-react";
import type { PolicyItem, SafetyProfile } from "@/src/types/chat";

interface SafetyPanelProps {
  open: boolean;
  onClose: () => void;
  allowed: PolicyItem[];
  restricted: PolicyItem[];
  safetyProfile: SafetyProfile;
  onChangeSafetyProfile: (profile: SafetyProfile) => void;
}

export function SafetyPanel({
  open,
  onClose,
  allowed,
  restricted,
  safetyProfile,
  onChangeSafetyProfile,
}: SafetyPanelProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="safety-panel-title"
    >
      <div
        className="w-full max-w-md h-full flex flex-col bg-white dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <h2
              id="safety-panel-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
            >
              Safety boundaries
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close safety panel"
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-7">
          <section className="space-y-2.5">
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Clarity always operates with built-in safeguards. These boundaries are enforced on the server and cannot be disabled, ensuring a safe workspace inside your browser.
            </p>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Response mode
            </h3>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onChangeSafetyProfile("standard")}
                className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  safetyProfile === "standard"
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                Standard safeguarded
              </button>
              <button
                type="button"
                onClick={() => onChangeSafetyProfile("educational")}
                className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  safetyProfile === "educational"
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                Educational strict
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {safetyProfile === "educational"
                ? "Uses plain, family-friendly language suited for studying and guided learning."
                : "Balances direct technical clarity with full safety protections on every reply."}
            </p>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              What Clarity helps with
            </h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
              {allowed.map((item) => (
                <div key={item.id} className="py-3.5 space-y-1">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {item.title}
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {item.description}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-500">
                    {item.examples}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Always restricted
            </h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
              {restricted.map((item) => (
                <div key={item.id} className="py-3.5 space-y-1">
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {item.title}
                  </div>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {item.description}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-500">
                    {item.examples}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
            Conversations are saved locally in your browser. Prompts are processed transiently and are not stored on the AI server.
          </p>
        </div>
      </div>
    </div>
  );
}
