import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  AudioLines,
  FileText,
  Globe,
  Loader2,
  Mic,
  Paperclip,
  Square,
  X,
} from "lucide-react";
import type { Attachment, ModelOption, ResponseStyle, RolePreset } from "@/src/types/chat";

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onSubmitDirect?: (text: string) => void;
  onStop: () => void;
  isStreaming: boolean;
  attachments: Attachment[];
  onAddAttachments: (files: Attachment[]) => void;
  onRemoveAttachment: (id: string) => void;
  style: ResponseStyle;
  onChangeStyle: (style: ResponseStyle) => void;
  model: string;
  onChangeModel: (model: string) => void;
  models: ModelOption[];
  webSearch: boolean;
  onToggleWebSearch: () => void;
  rolePreset: RolePreset;
  onOpenInstructions: () => void;
  onOpenVoice: () => void;
}

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_TEXT_BYTES = 250 * 1024;
const ACCEPTED_TYPES =
  "image/png,image/jpeg,image/webp,image/gif,.txt,.md,.csv,.json,.js,.jsx,.ts,.tsx,.py,.html,.css,.sql,.xml,.yaml,.yml";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function Composer({
  value,
  onChange,
  onSubmit,
  onSubmitDirect,
  onStop,
  isStreaming,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
  style,
  onChangeStyle,
  model,
  onChangeModel,
  models,
  webSearch,
  onToggleWebSearch,
  rolePreset,
  onOpenInstructions,
  onOpenVoice,
}: ComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelDictationRef = useRef<boolean>(false);
  const autoSendDictationRef = useRef<boolean>(false);
  const timerRef = useRef<number | null>(null);

  const [fileError, setFileError] = useState<string | null>(null);
  const [dictating, setDictating] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const canSend =
    (value.trim().length > 0 || attachments.length > 0) &&
    !isStreaming &&
    !dictating &&
    !transcribing;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (canSend) onSubmit();
    }
  };

  const cleanupRecording = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
    setDictating(false);
    setRecordSeconds(0);
  };

  const startDictation = async () => {
    setFileError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setFileError("Voice dictation is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      cancelDictationRef.current = false;

      const preferredMime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/mp4")
        ? "audio/mp4"
        : "";

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      recorder.onstop = async () => {
        const mimeType = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        const wasCancelled = cancelDictationRef.current;
        const shouldAutoSend = autoSendDictationRef.current;
        autoSendDictationRef.current = false;
        cleanupRecording();

        if (wasCancelled || blob.size === 0) return;

        setTranscribing(true);
        try {
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result ?? ""));
            reader.onerror = () => reject(new Error("Could not read recording."));
            reader.readAsDataURL(blob);
          });
          const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;

          const res = await fetch("/api/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ audio: base64, mimeType }),
          });
          const payload = (await res.json().catch(() => ({}))) as {
            text?: string;
            error?: string;
          };
          if (!res.ok) {
            throw new Error(payload.error || "Transcription failed.");
          }
          if (payload.text) {
            const separator = value.trim().length > 0 ? " " : "";
            const combined = `${value}${separator}${payload.text}`;
            if (shouldAutoSend && onSubmitDirect) {
              onChange("");
              onSubmitDirect(combined);
            } else {
              onChange(combined);
              window.setTimeout(() => textareaRef.current?.focus(), 40);
            }
          }
        } catch (err) {
          setFileError(
            err instanceof Error ? err.message : "Could not transcribe that recording."
          );
        } finally {
          setTranscribing(false);
        }
      };

      recorder.start();
      setDictating(true);
      setRecordSeconds(0);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      cleanupRecording();
      const name = (err as Error)?.name;
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setFileError("Microphone permission was blocked. Allow access to dictate.");
      } else {
        setFileError("Unable to start microphone recording.");
      }
    }
  };

  const stopDictation = (cancel: boolean, sendImmediately = false) => {
    cancelDictationRef.current = cancel;
    autoSendDictationRef.current = sendImmediately;
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    } else {
      cleanupRecording();
    }
  };

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setFileError(null);
    const added: Attachment[] = [];

    for (const file of Array.from(fileList).slice(0, 4 - attachments.length)) {
      const isImage = file.type.startsWith("image/");
      if (isImage) {
        if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
          setFileError("Unsupported image format. Use PNG, JPEG, WebP, or GIF.");
          continue;
        }
        if (file.size > MAX_IMAGE_BYTES) {
          setFileError(`${file.name} exceeds the 4 MB image limit.`);
          continue;
        }
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ""));
          reader.onerror = () => reject(new Error("Failed to read file"));
          reader.readAsDataURL(file);
        });
        const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;
        added.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          kind: "image",
          mimeType: file.type,
          data: base64,
          previewUrl: dataUrl,
          sizeBytes: file.size,
        });
      } else {
        if (file.size > MAX_TEXT_BYTES) {
          setFileError(`${file.name} exceeds the 250 KB text file limit.`);
          continue;
        }
        const text = await file.text();
        added.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          kind: "text",
          mimeType: file.type || "text/plain",
          data: text,
          sizeBytes: file.size,
        });
      }
    }

    if (added.length > 0) {
      onAddAttachments(added);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  return (
    <div className="w-full max-w-[780px] mx-auto px-4 pb-4 pt-2">
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm focus-within:border-slate-400 dark:focus-within:border-slate-600 transition-colors">
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 px-4 pt-3">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 pl-2 pr-1.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
              >
                {att.kind === "image" && att.previewUrl ? (
                  <img
                    src={att.previewUrl}
                    alt={att.name}
                    className="w-7 h-7 rounded object-cover shrink-0"
                  />
                ) : (
                  <FileText className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
                )}
                <span className="max-w-[140px] truncate">{att.name}</span>
                <span className="text-slate-400 tabular-nums">{formatSize(att.sizeBytes)}</span>
                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.id)}
                  aria-label={`Remove ${att.name}`}
                  className="p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {fileError && (
          <div className="px-4 pt-2.5 text-xs text-red-600 dark:text-red-400 flex items-center justify-between gap-2">
            <span>{fileError}</span>
            <button
              type="button"
              onClick={() => setFileError(null)}
              className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {dictating ? (
          <div className="flex items-center justify-between gap-3 px-4 py-4">
            <div className="flex items-center gap-2.5 text-sm text-slate-800 dark:text-slate-100">
              <Mic className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />
              <span>Listening for dictation</span>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-code tabular-nums">
                {formatDuration(recordSeconds)}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => stopDictation(true, false)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => stopDictation(false, false)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Insert text
              </button>
              {onSubmitDirect && (
                <button
                  type="button"
                  onClick={() => stopDictation(false, true)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-700 text-white hover:bg-blue-800"
                >
                  Send now
                </button>
              )}
            </div>
          </div>
        ) : transcribing ? (
          <div className="flex items-center gap-2 px-4 py-4 text-sm text-slate-600 dark:text-slate-300">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
            <span>Transcribing recording...</span>
          </div>
        ) : (
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={webSearch ? "Search the web with Clarity..." : "Message Clarity..."}
            aria-label="Message input"
            className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none max-h-[200px]"
          />
        )}

        <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ACCEPTED_TYPES}
              onChange={(e) => handleFiles(e.target.files)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={attachments.length >= 4 || dictating}
              title="Attach image or text file"
              aria-label="Attach image or text file"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => void startDictation()}
              disabled={isStreaming || dictating || transcribing}
              title="Dictate into message box"
              aria-label="Dictate into message box"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <Mic className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onToggleWebSearch}
              aria-pressed={webSearch}
              title="Toggle web search with citations"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                webSearch
                  ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent"
              }`}
            >
              <Globe className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Search</span>
            </button>

            <div className="hidden md:inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
              {(["concise", "balanced", "detailed"] as ResponseStyle[]).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => onChangeStyle(opt)}
                  className={`px-2 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 ${
                    style === opt
                      ? "bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 shadow-sm"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="Response model"
              value={model}
              onChange={(e) => onChangeModel(e.target.value)}
              disabled={webSearch}
              title={webSearch ? "Web search uses Balanced" : "Select model"}
              className="text-xs font-medium bg-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-50 rounded-md px-2 py-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id} className="bg-white dark:bg-slate-900">
                  {m.label}
                </option>
              ))}
            </select>

            {isStreaming ? (
              <button
                type="button"
                onClick={onStop}
                title="Stop generating"
                aria-label="Stop generating"
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 hover:bg-slate-700 dark:hover:bg-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : canSend ? (
              <button
                type="button"
                onClick={onSubmit}
                title="Send message"
                aria-label="Send message"
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-blue-700 dark:bg-blue-600 text-white hover:bg-blue-800 dark:hover:bg-blue-500 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenVoice}
                title="Start voice mode"
                aria-label="Start voice mode"
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 hover:bg-slate-800 dark:hover:bg-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <AudioLines className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span>AI replies can make mistakes</span>
        <span aria-hidden="true">·</span>
        {rolePreset !== "general" ? (
          <button
            type="button"
            onClick={onOpenInstructions}
            className="capitalize text-blue-700 dark:text-blue-400 hover:underline"
          >
            {rolePreset === "reviewer" ? "Code reviewer" : rolePreset} mode
          </button>
        ) : (
          <span>Safety boundaries remain active</span>
        )}
      </div>
    </div>
  );
}
