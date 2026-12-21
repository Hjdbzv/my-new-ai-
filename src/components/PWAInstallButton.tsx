import { useState } from "react";
import { Download, X } from "lucide-react";
import { usePWAInstall } from "@/src/hooks/usePWAInstall";

interface PWAInstallButtonProps {
  variant?: "sidebar" | "compact";
}

export function PWAInstallButton({ variant = "sidebar" }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const buttonClass =
    variant === "sidebar"
      ? "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
      : "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-blue-700 dark:text-blue-400 border border-blue-200 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors whitespace-nowrap shrink-0";

  if (isInstallable) {
    return (
      <button type="button" onClick={() => void install()} className={buttonClass}>
        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
        Install app
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={buttonClass}
      >
        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
        Install app
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          onClick={() => setShowGuide(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3
                id="install-guide-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Install Clarity as an app
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2 text-sm text-slate-600 dark:text-slate-300 list-decimal pl-5 leading-relaxed">
                <li>Tap the <strong>Share</strong> button in Safari.</li>
                <li>Scroll down and choose <strong>Add to Home Screen</strong>.</li>
                <li>Tap <strong>Add</strong> to launch Clarity like a native app.</li>
              </ol>
            ) : (
              <ol className="space-y-2 text-sm text-slate-600 dark:text-slate-300 list-decimal pl-5 leading-relaxed">
                <li>Open Clarity in <strong>Chrome</strong> or <strong>Edge</strong> on its own tab.</li>
                <li>Click the <strong>Install</strong> icon on the right side of the address bar (or open the browser menu and select <strong>Install Clarity</strong> / <strong>Apps → Install this site as an app</strong>).</li>
                <li>Clarity opens in its own standalone window and appears in your Start menu or Home screen.</li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2 rounded-lg text-sm font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 hover:bg-slate-800 dark:hover:bg-white transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
