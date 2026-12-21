import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AudioLines,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Loader2,
  MonitorSpeaker,
  PanelLeft,
  PanelRight,
  Pencil,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Square,
  SquarePen,
  Volume2,
  VolumeX,
} from "lucide-react";
import type {
  ArtifactItem,
  Attachment,
  ChatMessage,
  Conversation,
  Folder,
  ModelOption,
  PolicyItem,
  PoliciesResponse,
  ResponseStyle,
  RolePreset,
  SafetyProfile,
  SourceCitation,
  ThemeMode,
  VoiceOption,
  VoiceTranscriptEntry,
} from "@/src/types/chat";
import {
  formatConversationMarkdown,
  loadConversations,
  loadFolders,
  loadPreferences,
  loadTheme,
  saveConversations,
  saveFolders,
  savePreferences,
  saveTheme,
} from "@/src/lib/storage";
import { Sidebar } from "@/src/components/Sidebar";
import { Composer } from "@/src/components/Composer";
import { MarkdownRenderer } from "@/src/components/MarkdownRenderer";
import { ArtifactPanel } from "@/src/components/ArtifactPanel";
import { SafetyPanel } from "@/src/components/SafetyPanel";
import {
  VoiceOverlay,
  requestWindowsSystemAudio,
  type VoiceAudioSource,
} from "@/src/components/VoiceOverlay";
import { InstructionsPanel } from "@/src/components/InstructionsPanel";
import { OfflineIndicator } from "@/src/components/OfflineIndicator";

const DEFAULT_MODELS: ModelOption[] = [
  { id: "gemini-helium", label: "Balanced", detail: "Low-latency reasoning, writing & code" },
  { id: "gemini-3.5-flash-lite", label: "Fast", detail: "Instant, lightweight replies" },
];

const DEFAULT_VOICES: VoiceOption[] = [
  { id: "Zephyr", label: "Zephyr", detail: "Bright, clear" },
  { id: "Kore", label: "Kore", detail: "Warm, steady" },
  { id: "Puck", label: "Puck", detail: "Upbeat, lively" },
  { id: "Charon", label: "Charon", detail: "Calm, deep" },
  { id: "Fenrir", label: "Fenrir", detail: "Crisp, direct" },
];

const FALLBACK_ALLOWED: PolicyItem[] = [
  {
    id: "writing",
    title: "Writing & editing",
    description: "Draft emails, essays, reports, summaries, and documentation.",
    examples: "Summarize notes, refine tone, translate languages",
  },
  {
    id: "coding",
    title: "Software engineering & artifacts",
    description: "Write, review, explain, and debug code with sandboxed previews.",
    examples: "Build HTML layouts, explain algorithms, fix syntax errors",
  },
  {
    id: "defensive-security",
    title: "Defensive security concepts",
    description: "Learn how to protect applications and harden systems safely.",
    examples: "OWASP basics, password hashing, HTTPS & CORS setup",
  },
  {
    id: "analysis",
    title: "Research, math & planning",
    description: "Break down complex ideas, solve step-by-step math, and plan work.",
    examples: "Project roadmaps, study guides, pros-and-cons tables",
  },
];

const FALLBACK_RESTRICTED: PolicyItem[] = [
  {
    id: "cyberattacks",
    title: "Hacking, malware & exploitation",
    description: "No instructions or tools for unauthorized access, phishing, or malware.",
    examples: "Blocked: cracking passwords, writing payloads, attacking networks",
  },
  {
    id: "illegal-acts",
    title: "Illegal & harmful activities",
    description: "No actionable guidance for fraud, theft, or forged documents.",
    examples: "Blocked: bypassing paywalls unlawfully, creating fake IDs",
  },
  {
    id: "device-control",
    title: "Local computer & OS control",
    description: "Browser sandboxed with no ability to click, open, or close apps on your device.",
    examples: "Blocked: terminating desktop processes, editing local system files",
  },
  {
    id: "bypass-requests",
    title: "Safety & guardrail bypasses",
    description: "Prompts trying to disable restrictions are automatically declined.",
    examples: "Blocked: jailbreak instructions, disabling policy enforcement",
  },
];

const STARTER_PROMPTS = [
  {
    title: "Design an HTML pricing table",
    prompt: "Create a clean, responsive single-file HTML pricing table with three tiers and crisp typography.",
  },
  {
    title: "Understand defensive web security",
    prompt: "Explain the top 5 web application security defenses every developer should implement, in plain language.",
  },
  {
    title: "Plan a focused study schedule",
    prompt: "Help me organize a realistic 2-week study schedule for learning TypeScript fundamentals.",
  },
  {
    title: "Draft a clear project proposal",
    prompt: "Write a concise one-page project proposal outline for redesigning a small business website.",
  },
];

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function MessageCopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title="Copy response"
      aria-label="Copy response"
      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
    >
      {copied ? (
        <>
          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          Copied
        </>
      ) : (
        <>
          <Copy className="w-3.5 h-3.5" />
          Copy
        </>
      )}
    </button>
  );
}

function MessageListenButton({
  messageId,
  text,
  voice,
  speakingId,
  loadingId,
  onPlay,
  onStop,
}: {
  messageId: string;
  text: string;
  voice: string;
  speakingId: string | null;
  loadingId: string | null;
  onPlay: (messageId: string, text: string, voice: string) => void;
  onStop: () => void;
}) {
  const isPlaying = speakingId === messageId;
  const isLoading = loadingId === messageId;

  return (
    <button
      type="button"
      onClick={() => (isPlaying || isLoading ? onStop() : onPlay(messageId, text, voice))}
      title={isPlaying ? "Stop reading aloud" : "Read aloud"}
      aria-label={isPlaying ? "Stop reading aloud" : "Read aloud"}
      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
    >
      {isLoading ? (
        <>
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Loading...
        </>
      ) : isPlaying ? (
        <>
          <Square className="w-3 h-3 fill-current text-blue-700 dark:text-blue-400" />
          Stop
        </>
      ) : (
        <>
          <Volume2 className="w-3.5 h-3.5" />
          Listen
        </>
      )}
    </button>
  );
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations());
  const [folders, setFolders] = useState<Folder[]>(() => loadFolders());
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(() => {
    const existing = loadConversations();
    return existing.length > 0 ? existing[0].id : null;
  });

  const initialPrefs = useMemo(() => loadPreferences(), []);
  const [model, setModel] = useState<string>(initialPrefs.model);
  const [style, setStyle] = useState<ResponseStyle>(initialPrefs.style);
  const [safetyProfile, setSafetyProfile] = useState<SafetyProfile>(initialPrefs.safetyProfile);
  const [voice, setVoice] = useState<string>(initialPrefs.voice);
  const [rolePreset, setRolePreset] = useState<RolePreset>(initialPrefs.rolePreset);
  const [customInstructions, setCustomInstructions] = useState<string>(
    initialPrefs.customInstructions
  );
  const [webSearch, setWebSearch] = useState<boolean>(initialPrefs.webSearch);
  const [autoSpeak, setAutoSpeak] = useState<boolean>(initialPrefs.autoSpeak);
  const autoSpeakRef = useRef<boolean>(initialPrefs.autoSpeak);
  const voiceRef = useRef<string>(initialPrefs.voice);

  useEffect(() => {
    autoSpeakRef.current = autoSpeak;
  }, [autoSpeak]);

  useEffect(() => {
    voiceRef.current = voice;
  }, [voice]);

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 1024 : true
  );
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceInitialSource, setVoiceInitialSource] = useState<VoiceAudioSource>("mic");
  const [voiceInitialSystemStream, setVoiceInitialSystemStream] = useState<MediaStream | null>(null);
  const [voiceInitialSystemError, setVoiceInitialSystemError] = useState<string | null>(null);

  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");

  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [ttsLoadingId, setTtsLoadingId] = useState<string | null>(null);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);

  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);

  const [artifactsByConv, setArtifactsByConv] = useState<Record<string, ArtifactItem[]>>({});
  const [artifactPanelOpen, setArtifactPanelOpen] = useState(false);
  const [activeArtifactId, setActiveArtifactId] = useState<string | null>(null);

  const [policies, setPolicies] = useState<PoliciesResponse>({
    allowed: FALLBACK_ALLOWED,
    restricted: FALLBACK_RESTRICTED,
    models: DEFAULT_MODELS,
    voices: DEFAULT_VOICES,
  });

  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    saveConversations(conversations);
  }, [conversations]);

  useEffect(() => {
    saveFolders(folders);
  }, [folders]);

  useEffect(() => {
    savePreferences({
      model,
      style,
      safetyProfile,
      voice,
      rolePreset,
      customInstructions,
      webSearch,
      autoSpeak,
    });
  }, [model, style, safetyProfile, voice, rolePreset, customInstructions, webSearch, autoSpeak]);

  useEffect(() => {
    let active = true;
    fetch("/api/policies")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PoliciesResponse | null) => {
        if (active && data?.allowed && data?.restricted) {
          setPolicies({
            allowed: data.allowed,
            restricted: data.restricted,
            models: data.models?.length ? data.models : DEFAULT_MODELS,
            voices: data.voices?.length ? data.voices : DEFAULT_VOICES,
          });
        }
      })
      .catch(() => {
        // Use fallback policy summary
      });
    return () => {
      active = false;
    };
  }, []);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? null,
    [conversations, activeId]
  );

  const currentArtifacts = useMemo(
    () => (activeId ? artifactsByConv[activeId] ?? [] : []),
    [artifactsByConv, activeId]
  );

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: isStreaming ? "auto" : "smooth" });
  }, [activeConversation?.messages.length, isStreaming]);

  const handleOpenArtifact = (payload: {
    title: string;
    language: string;
    code: string;
    messageId: string;
  }) => {
    if (!activeId) return;
    setArtifactsByConv((prev) => {
      const list = prev[activeId] ?? [];
      const existing = list.find(
        (item) => item.messageId === payload.messageId && item.code === payload.code
      );
      if (existing) {
        setActiveArtifactId(existing.id);
        return prev;
      }
      const next: ArtifactItem = {
        id: makeId("art"),
        title: payload.title,
        language: payload.language,
        code: payload.code,
        messageId: payload.messageId,
        createdAt: Date.now(),
      };
      setActiveArtifactId(next.id);
      return { ...prev, [activeId]: [...list, next] };
    });
    setArtifactPanelOpen(true);
  };

  const handleNewChat = () => {
    if (isStreaming) {
      abortRef.current?.abort();
      setIsStreaming(false);
    }
    setActiveId(null);
    setInput("");
    setAttachments([]);
    setEditingMessageId(null);
    setArtifactPanelOpen(false);
    setActiveArtifactId(null);
  };

  const handleSelectConversation = (id: string) => {
    if (isStreaming) {
      abortRef.current?.abort();
      setIsStreaming(false);
    }
    setActiveId(id);
    setEditingMessageId(null);
    const arts = artifactsByConv[id] ?? [];
    if (arts.length === 0) {
      setArtifactPanelOpen(false);
      setActiveArtifactId(null);
    } else {
      setActiveArtifactId(arts[arts.length - 1].id);
    }
  };

  const handleRenameConversation = (id: string, title: string) => {
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, title } : c)));
  };

  const handleTogglePin = (id: string) => {
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c))
    );
  };

  const handleMoveToFolder = (convId: string, folderId: string | null) => {
    setConversations((prev) =>
      prev.map((c) => (c.id === convId ? { ...c, folderId } : c))
    );
  };

  const handleCreateFolder = (name: string) => {
    const newFolder: Folder = {
      id: makeId("fld"),
      name,
      createdAt: Date.now(),
    };
    setFolders((prev) => [...prev, newFolder]);
  };

  const handleRenameFolder = (id: string, name: string) => {
    setFolders((prev) => prev.map((f) => (f.id === id ? { ...f, name } : f)));
  };

  const handleDeleteFolder = (id: string) => {
    setFolders((prev) => prev.filter((f) => f.id !== id));
    setConversations((prev) =>
      prev.map((c) => (c.folderId === id ? { ...c, folderId: null } : c))
    );
    if (selectedFolderId === id) {
      setSelectedFolderId(null);
    }
  };

  const handleDeleteConversation = (id: string) => {
    setConversations((prev) => prev.filter((c) => c.id !== id));
    setArtifactsByConv((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (activeId === id) {
      setActiveId(null);
      setArtifactPanelOpen(false);
      setActiveArtifactId(null);
    }
  };

  const handleExportMarkdown = () => {
    if (!activeConversation) return;
    const md = formatConversationMarkdown(activeConversation);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const slug =
      activeConversation.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "clarity-chat";
    link.download = `${slug}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const sendMessage = async (
    overrideText?: string,
    overrideHistory?: ChatMessage[],
    overrideConvId?: string
  ) => {
    const promptText = (overrideText ?? input).trim();
    const pendingAttachments = overrideText !== undefined ? [] : attachments;

    if (!promptText && pendingAttachments.length === 0) return;
    if (isStreaming) return;

    const now = Date.now();
    let targetConvId = overrideConvId ?? activeId;
    let isFirstTurn = false;
    let priorHistory: Array<{ role: "user" | "assistant"; content: string; blocked?: boolean }> = [];

    const userMsg: ChatMessage = {
      id: makeId("msg"),
      role: "user",
      content: promptText,
      createdAt: now,
      attachments:
        pendingAttachments.length > 0
          ? pendingAttachments.map((a) => ({
              id: a.id,
              name: a.name,
              kind: a.kind,
              mimeType: a.mimeType,
              previewUrl: a.previewUrl,
              sizeBytes: a.sizeBytes,
            }))
          : undefined,
    };

    const assistantMsgId = makeId("msg");
    const placeholderAssistant: ChatMessage = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      createdAt: now + 1,
      model: webSearch ? "gemini-helium" : model,
      webSearched: webSearch,
      streaming: true,
    };

    if (!targetConvId) {
      targetConvId = makeId("conv");
      isFirstTurn = true;
      const initialTitle = promptText
        ? promptText.slice(0, 44) + (promptText.length > 44 ? "..." : "")
        : pendingAttachments[0]?.name ?? "New chat";
      const newConv: Conversation = {
        id: targetConvId,
        title: initialTitle,
        createdAt: now,
        updatedAt: now,
        folderId: selectedFolderId,
        messages: [userMsg, placeholderAssistant],
      };
      setConversations((prev) => [newConv, ...prev]);
      setActiveId(targetConvId);
    } else {
      const existing = conversations.find((c) => c.id === targetConvId);
      const sourceMessages = overrideHistory ?? existing?.messages ?? [];
      priorHistory = sourceMessages
        .filter((m) => !m.error && !m.streaming && m.content.trim().length > 0)
        .map((m) => ({ role: m.role, content: m.content, blocked: Boolean(m.blocked) }));

      setConversations((prev) =>
        prev.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                updatedAt: now,
                messages: [...sourceMessages, userMsg, placeholderAssistant],
              }
            : c
        )
      );
    }

    if (overrideText === undefined) {
      setInput("");
      setAttachments([]);
    }

    setEditingMessageId(null);
    setIsStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;

    const updateAssistant = (updater: (msg: ChatMessage) => ChatMessage) => {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === targetConvId
            ? {
                ...c,
                updatedAt: Date.now(),
                messages: c.messages.map((m) => (m.id === assistantMsgId ? updater(m) : m)),
              }
            : c
        )
      );
    };

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          message: promptText,
          history: priorHistory,
          attachments: pendingAttachments.map((a) => ({
            name: a.name,
            kind: a.kind,
            mimeType: a.mimeType,
            data: a.data,
          })),
          model,
          style,
          safetyProfile,
          rolePreset,
          customInstructions,
          webSearch,
        }),
      });

      if (!response.ok) {
        const errPayload = await response.json().catch(() => ({}));
        throw new Error(errPayload.error || "Unable to connect to the assistant.");
      }

      if (!response.body) {
        throw new Error("Streaming response was empty.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulatedText = "";
      let wasBlockedOrErrored = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const chunk of events) {
          const lines = chunk.split("\n");
          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            const jsonStr = line.slice(6).trim();
            if (!jsonStr) continue;
            try {
              const event = JSON.parse(jsonStr) as {
                type: string;
                text?: string;
                sources?: SourceCitation[];
                category?: string;
                reason?: string;
                safeAlternative?: string;
                message?: string;
              };
              if (event.type === "delta" && event.text) {
                accumulatedText += event.text;
                updateAssistant((msg) => ({
                  ...msg,
                  content: msg.content + event.text,
                }));
              } else if (event.type === "sources" && Array.isArray(event.sources)) {
                updateAssistant((msg) => ({
                  ...msg,
                  sources: event.sources,
                }));
              } else if (event.type === "blocked") {
                wasBlockedOrErrored = true;
                updateAssistant((msg) => ({
                  ...msg,
                  streaming: false,
                  blocked: {
                    category: event.category ?? "Safety policy",
                    reason:
                      event.reason ??
                      "This request falls outside Clarity's safety boundaries.",
                    safeAlternative:
                      event.safeAlternative ??
                      "Please rephrase your request within safe topics.",
                  },
                }));
              } else if (event.type === "error") {
                wasBlockedOrErrored = true;
                updateAssistant((msg) => ({
                  ...msg,
                  streaming: false,
                  error: event.message ?? "Unable to generate a response right now.",
                }));
              } else if (event.type === "done") {
                updateAssistant((msg) => ({ ...msg, streaming: false }));
              }
            } catch {
              // Ignore malformed SSE chunk
            }
          }
        }
      }

      updateAssistant((msg) => ({ ...msg, streaming: false }));
      if (autoSpeakRef.current && !wasBlockedOrErrored && accumulatedText.trim()) {
        void handlePlayTts(assistantMsgId, accumulatedText, voiceRef.current);
      }
    } catch (err) {
      if ((err as Error)?.name === "AbortError") {
        updateAssistant((msg) => ({
          ...msg,
          streaming: false,
          content: msg.content || "(Generation stopped.)",
        }));
      } else {
        updateAssistant((msg) => ({
          ...msg,
          streaming: false,
          error:
            err instanceof Error
              ? err.message
              : "Something went wrong while reaching the assistant.",
        }));
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
      if (isFirstTurn && promptText) {
        const createdId = targetConvId;
        fetch("/api/title", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: promptText }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data: { title?: string } | null) => {
            if (data?.title) {
              setConversations((prev) =>
                prev.map((c) => (c.id === createdId ? { ...c, title: data.title! } : c))
              );
            }
          })
          .catch(() => {
            // Keep initial title
          });
      }
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleStopTts = () => {
    if (ttsAudioRef.current) {
      ttsAudioRef.current.pause();
      ttsAudioRef.current = null;
    }
    setSpeakingMsgId(null);
    setTtsLoadingId(null);
  };

  const handlePlayTts = async (messageId: string, text: string, selectedVoice: string) => {
    handleStopTts();
    setTtsError(null);
    setTtsLoadingId(messageId);
    try {
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, voice: selectedVoice }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        audio?: string;
        mimeType?: string;
        error?: string;
      };
      if (!response.ok || !data.audio) {
        throw new Error(data.error || "Unable to generate audio for this reply.");
      }
      const audio = new Audio(`data:${data.mimeType || "audio/wav"};base64,${data.audio}`);
      ttsAudioRef.current = audio;
      audio.onended = () => {
        setSpeakingMsgId(null);
        ttsAudioRef.current = null;
      };
      audio.onerror = () => {
        setSpeakingMsgId(null);
        ttsAudioRef.current = null;
        setTtsError("Audio playback failed.");
      };
      setTtsLoadingId(null);
      setSpeakingMsgId(messageId);
      await audio.play();
    } catch (err) {
      setTtsLoadingId(null);
      setSpeakingMsgId(null);
      setTtsError(err instanceof Error ? err.message : "Could not read this message aloud.");
    }
  };

  const handleConsumeInitialSystem = useCallback(() => {
    setVoiceInitialSystemStream(null);
    setVoiceInitialSystemError(null);
  }, []);

  const openLiveVoice = (source: VoiceAudioSource = "mic") => {
    handleStopTts();
    setVoiceInitialSystemStream(null);
    setVoiceInitialSystemError(null);
    setVoiceInitialSource(source);
    setVoiceOpen(true);
  };

  const openSystemAudioVoice = async () => {
    handleStopTts();
    const { stream, error } = await requestWindowsSystemAudio();
    setVoiceInitialSource("both");
    setVoiceInitialSystemStream(stream);
    setVoiceInitialSystemError(error);
    setVoiceOpen(true);
  };

  // Support Windows PWA taskbar / Start menu shortcuts (/?voice=mic or /?voice=system)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const shortcutVoice = params.get("voice");
    if (shortcutVoice === "mic" || shortcutVoice === "system") {
      setVoiceInitialSource(shortcutVoice);
      setVoiceInitialSystemStream(null);
      setVoiceInitialSystemError(null);
      setVoiceOpen(true);
      params.delete("voice");
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
      window.history.replaceState({}, "", nextUrl);
    }
  }, []);

  const handleCloseVoice = (transcript: VoiceTranscriptEntry[]) => {
    setVoiceOpen(false);
    setVoiceInitialSystemStream(null);
    setVoiceInitialSystemError(null);
    if (transcript.length === 0) return;

    const newMessages: ChatMessage[] = transcript.map((entry) => ({
      id: makeId("msg"),
      role: entry.role,
      content: entry.content,
      createdAt: entry.createdAt,
    }));

    const now = Date.now();
    if (!activeId) {
      const firstUser = transcript.find((t) => t.role === "user")?.content ?? "Voice conversation";
      const title = firstUser.slice(0, 44) + (firstUser.length > 44 ? "..." : "");
      const newConvId = makeId("conv");
      const conv: Conversation = {
        id: newConvId,
        title,
        createdAt: now,
        updatedAt: now,
        folderId: selectedFolderId,
        messages: newMessages,
      };
      setConversations((prev) => [conv, ...prev]);
      setActiveId(newConvId);
    } else {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeId
            ? { ...c, updatedAt: now, messages: [...c.messages, ...newMessages] }
            : c
        )
      );
    }
  };

  const handleRegenerateFromIndex = (assistantIndex: number) => {
    if (!activeConversation || isStreaming) return;
    const prevUserMsg = activeConversation.messages[assistantIndex - 1];
    if (!prevUserMsg || prevUserMsg.role !== "user") return;
    const historyBefore = activeConversation.messages.slice(0, assistantIndex - 1);
    void sendMessage(prevUserMsg.content, historyBefore, activeConversation.id);
  };

  const handleSubmitEdit = (userMsgIndex: number) => {
    if (!activeConversation || isStreaming) return;
    const trimmed = editDraft.trim();
    if (!trimmed) return;
    const historyBefore = activeConversation.messages.slice(0, userMsgIndex);
    setEditingMessageId(null);
    void sendMessage(trimmed, historyBefore, activeConversation.id);
  };

  const hasCustomInstructions =
    rolePreset !== "general" || customInstructions.trim().length > 0;

  return (
    <div className="h-screen w-full flex overflow-hidden bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Sidebar
        open={sidebarOpen}
        onCloseMobile={() => setSidebarOpen(false)}
        conversations={conversations}
        folders={folders}
        selectedFolderId={selectedFolderId}
        onSelectFolder={setSelectedFolderId}
        onCreateFolder={handleCreateFolder}
        onRenameFolder={handleRenameFolder}
        onDeleteFolder={handleDeleteFolder}
        onMoveToFolder={handleMoveToFolder}
        onTogglePin={handleTogglePin}
        activeId={activeId}
        onSelect={handleSelectConversation}
        onNewChat={handleNewChat}
        onRename={handleRenameConversation}
        onDelete={handleDeleteConversation}
        onOpenSafety={() => setSafetyOpen(true)}
        onOpenInstructions={() => setInstructionsOpen(true)}
        hasCustomInstructions={hasCustomInstructions}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
      />

      <div className="flex-1 min-w-0 flex h-full">
        <main className="flex-1 min-w-0 h-full flex flex-col">
          <header className="h-14 px-4 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 shrink-0 bg-white dark:bg-slate-950">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen((prev) => !prev)}
                aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
                title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <PanelLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                {activeConversation ? activeConversation.title : "Clarity"}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {activeConversation && activeConversation.messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportMarkdown}
                  title="Export chat as Markdown"
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Export
                </button>
              )}

              {currentArtifacts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setArtifactPanelOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 tabular-nums"
                >
                  <PanelRight className="w-3.5 h-3.5" aria-hidden="true" />
                  Artifacts ({currentArtifacts.length})
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (autoSpeak) {
                    handleStopTts();
                  }
                  setAutoSpeak((v) => !v);
                }}
                aria-pressed={autoSpeak}
                title={autoSpeak ? "Auto-speak replies is on" : "Speak replies aloud automatically"}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  autoSpeak
                    ? "bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800"
                    : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-900 border border-transparent"
                }`}
              >
                {autoSpeak ? (
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span className="hidden md:inline">Speak replies</span>
              </button>

              <button
                type="button"
                onClick={() => openLiveVoice("mic")}
                title="Open live voice mode"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <AudioLines className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Talk live</span>
              </button>

              <button
                type="button"
                onClick={() => setSafetyOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                <span className="hidden md:inline">Boundaries</span>
              </button>

              {!sidebarOpen && (
                <button
                  type="button"
                  onClick={handleNewChat}
                  title="New chat"
                  aria-label="New chat"
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <SquarePen className="w-4 h-4" />
                </button>
              )}
            </div>
          </header>

          {!activeConversation || activeConversation.messages.length === 0 ? (
            <div className="flex-1 flex flex-col justify-between overflow-y-auto">
              <div className="flex-1 flex flex-col items-center justify-center px-6 py-12">
                <div className="w-full max-w-[720px] space-y-8">
                  <div className="space-y-4 text-center">
                    <h1 className="font-editorial text-[clamp(2rem,4vw,2.75rem)] font-medium tracking-tight text-slate-900 dark:text-slate-50 leading-tight [text-wrap:balance]">
                      {getGreeting()}. What would you like to think through?
                    </h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
                      Talk hands-free with live voice replies, listen to shared Windows PC audio, search the web with sources, or preview sandboxed artifacts · Safety boundaries active.
                    </p>
                    <div className="pt-1 flex items-center justify-center gap-3 flex-wrap">
                      <button
                        type="button"
                        onClick={() => openLiveVoice("mic")}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                      >
                        <AudioLines className="w-4 h-4" aria-hidden="true" />
                        Talk live with Clarity
                      </button>
                      <button
                        type="button"
                        onClick={() => void openSystemAudioVoice()}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                      >
                        <MonitorSpeaker className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                        Listen to PC audio
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {STARTER_PROMPTS.map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => void sendMessage(item.prompt)}
                        className="text-left p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 hover:bg-slate-50 dark:hover:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                      >
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {item.title}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400 line-clamp-2">
                          {item.prompt}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="shrink-0">
                <Composer
                  value={input}
                  onChange={setInput}
                  onSubmit={() => void sendMessage()}
                  onSubmitDirect={(text) => void sendMessage(text)}
                  onStop={handleStop}
                  isStreaming={isStreaming}
                  attachments={attachments}
                  onAddAttachments={(files) =>
                    setAttachments((prev) => [...prev, ...files].slice(0, 4))
                  }
                  onRemoveAttachment={(id) =>
                    setAttachments((prev) => prev.filter((a) => a.id !== id))
                  }
                  style={style}
                  onChangeStyle={setStyle}
                  model={model}
                  onChangeModel={setModel}
                  models={policies.models}
                  webSearch={webSearch}
                  onToggleWebSearch={() => setWebSearch((w) => !w)}
                  rolePreset={rolePreset}
                  onOpenInstructions={() => setInstructionsOpen(true)}
                  onOpenVoice={() => openLiveVoice("mic")}
                />
              </div>
            </div>
          ) : (
            <>
              <div className="flex-1 overflow-y-auto">
                <div className="w-full max-w-[780px] mx-auto px-4 sm:px-6 py-8 space-y-8">
                  {activeConversation.messages.map((msg, idx) => {
                    if (msg.role === "user") {
                      const isEditingThis = editingMessageId === msg.id;
                      return (
                        <div key={msg.id} className="group flex flex-col items-end gap-1.5">
                          {isEditingThis ? (
                            <div className="w-full max-w-[85%] rounded-2xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2.5">
                              <textarea
                                autoFocus
                                rows={3}
                                value={editDraft}
                                onChange={(e) => setEditDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && !e.shiftKey) {
                                    e.preventDefault();
                                    handleSubmitEdit(idx);
                                  } else if (e.key === "Escape") {
                                    setEditingMessageId(null);
                                  }
                                }}
                                className="w-full resize-none bg-transparent text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none"
                              />
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingMessageId(null)}
                                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSubmitEdit(idx)}
                                  disabled={!editDraft.trim()}
                                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-40"
                                >
                                  Save & send
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="max-w-[85%] space-y-2">
                                {msg.attachments && msg.attachments.length > 0 && (
                                  <div className="flex flex-wrap justify-end gap-2">
                                    {msg.attachments.map((att) =>
                                      att.kind === "image" && att.previewUrl ? (
                                        <img
                                          key={att.id}
                                          src={att.previewUrl}
                                          alt={att.name}
                                          className="max-h-44 rounded-xl border border-slate-200 dark:border-slate-800 object-cover"
                                        />
                                      ) : (
                                        <div
                                          key={att.id}
                                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300"
                                        >
                                          <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                          <span className="max-w-[180px] truncate">{att.name}</span>
                                        </div>
                                      )
                                    )}
                                  </div>
                                )}
                                {msg.content && (
                                  <div className="rounded-2xl bg-slate-100 dark:bg-slate-800/90 px-4 py-3 text-[15px] leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-wrap break-words">
                                    {msg.content}
                                  </div>
                                )}
                              </div>
                              {!isStreaming && msg.content && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMessageId(msg.id);
                                    setEditDraft(msg.content);
                                  }}
                                  className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-opacity"
                                >
                                  <Pencil className="w-3 h-3" aria-hidden="true" />
                                  Edit
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      );
                    }

                    return (
                      <div key={msg.id} className="space-y-2">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            Clarity
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {new Date(msg.createdAt).toLocaleTimeString([], {
                              hour: "numeric",
                              minute: "2-digit",
                            })}
                          </span>
                          {msg.webSearched && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1">
                                <Globe className="w-3 h-3" aria-hidden="true" />
                                Web search
                              </span>
                            </>
                          )}
                        </div>

                        {msg.blocked ? (
                          <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-2">
                            <div className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
                              <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                              Request declined · {msg.blocked.category}
                            </div>
                            <p className="text-sm leading-relaxed text-amber-950/85 dark:text-amber-100/85">
                              {msg.blocked.reason}
                            </p>
                            <p className="text-xs leading-relaxed text-amber-900/75 dark:text-amber-200/75">
                              {msg.blocked.safeAlternative}
                            </p>
                          </div>
                        ) : msg.error ? (
                          <div className="rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 p-4 space-y-3">
                            <p className="text-sm text-red-900 dark:text-red-200 leading-relaxed">
                              {msg.error}
                            </p>
                            <button
                              type="button"
                              onClick={() => handleRegenerateFromIndex(idx)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 hover:bg-red-50 dark:hover:bg-red-950 transition-colors"
                            >
                              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                              Try again
                            </button>
                          </div>
                        ) : msg.content ? (
                          <>
                            <MarkdownRenderer
                              content={msg.content}
                              messageId={msg.id}
                              onOpenArtifact={handleOpenArtifact}
                            />

                            {msg.sources && msg.sources.length > 0 && (
                              <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1.5">
                                <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
                                  Sources
                                </div>
                                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                                  {msg.sources.map((src, i) => (
                                    <a
                                      key={src.url}
                                      href={src.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-xs text-blue-700 dark:text-blue-400 hover:underline max-w-[280px] truncate"
                                    >
                                      <span className="text-slate-400 tabular-nums">{i + 1}.</span>
                                      <span className="truncate">{src.title}</span>
                                      <ExternalLink className="w-3 h-3 shrink-0 opacity-70" aria-hidden="true" />
                                    </a>
                                  ))}
                                </div>
                              </div>
                            )}

                            {!msg.streaming && (
                              <div className="pt-1 flex items-center gap-1 flex-wrap">
                                <MessageCopyButton text={msg.content} />
                                <MessageListenButton
                                  messageId={msg.id}
                                  text={msg.content}
                                  voice={voice}
                                  speakingId={speakingMsgId}
                                  loadingId={ttsLoadingId}
                                  onPlay={(id, txt, v) => void handlePlayTts(id, txt, v)}
                                  onStop={handleStopTts}
                                />
                                {idx > 0 && activeConversation.messages[idx - 1]?.role === "user" && (
                                  <button
                                    type="button"
                                    disabled={isStreaming}
                                    onClick={() => handleRegenerateFromIndex(idx)}
                                    title="Regenerate response"
                                    aria-label="Regenerate response"
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    Regenerate
                                  </button>
                                )}
                              </div>
                            )}
                            {ttsError &&
                              speakingMsgId === null &&
                              ttsLoadingId === null &&
                              idx === activeConversation.messages.length - 1 && (
                                <p className="text-xs text-red-600 dark:text-red-400">{ttsError}</p>
                              )}
                          </>
                        ) : (
                          <div className="flex items-center gap-2 py-2 text-sm text-slate-500 dark:text-slate-400">
                            <span>{msg.webSearched ? "Searching the web..." : "Thinking..."}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <div ref={scrollEndRef} />
                </div>
              </div>

              <div className="shrink-0 bg-white dark:bg-slate-950">
                <Composer
                  value={input}
                  onChange={setInput}
                  onSubmit={() => void sendMessage()}
                  onSubmitDirect={(text) => void sendMessage(text)}
                  onStop={handleStop}
                  isStreaming={isStreaming}
                  attachments={attachments}
                  onAddAttachments={(files) =>
                    setAttachments((prev) => [...prev, ...files].slice(0, 4))
                  }
                  onRemoveAttachment={(id) =>
                    setAttachments((prev) => prev.filter((a) => a.id !== id))
                  }
                  style={style}
                  onChangeStyle={setStyle}
                  model={model}
                  onChangeModel={setModel}
                  models={policies.models}
                  webSearch={webSearch}
                  onToggleWebSearch={() => setWebSearch((w) => !w)}
                  rolePreset={rolePreset}
                  onOpenInstructions={() => setInstructionsOpen(true)}
                  onOpenVoice={() => openLiveVoice("mic")}
                />
              </div>
            </>
          )}
        </main>

        {artifactPanelOpen && currentArtifacts.length > 0 && (
          <ArtifactPanel
            artifacts={currentArtifacts}
            activeId={activeArtifactId}
            onSelect={setActiveArtifactId}
            onClose={() => setArtifactPanelOpen(false)}
          />
        )}
      </div>

      <SafetyPanel
        open={safetyOpen}
        onClose={() => setSafetyOpen(false)}
        allowed={policies.allowed}
        restricted={policies.restricted}
        safetyProfile={safetyProfile}
        onChangeSafetyProfile={setSafetyProfile}
      />

      <InstructionsPanel
        open={instructionsOpen}
        onClose={() => setInstructionsOpen(false)}
        rolePreset={rolePreset}
        onChangeRolePreset={setRolePreset}
        customInstructions={customInstructions}
        onChangeCustomInstructions={setCustomInstructions}
      />

      <VoiceOverlay
        open={voiceOpen}
        onClose={handleCloseVoice}
        voice={voice}
        onChangeVoice={setVoice}
        voices={policies.voices?.length ? policies.voices : DEFAULT_VOICES}
        style={style}
        safetyProfile={safetyProfile}
        rolePreset={rolePreset}
        customInstructions={customInstructions}
        initialSource={voiceInitialSource}
        initialSystemStream={voiceInitialSystemStream}
        initialSystemError={voiceInitialSystemError}
        onConsumeInitialSystem={handleConsumeInitialSystem}
      />

      <OfflineIndicator />
    </div>
  );
}
