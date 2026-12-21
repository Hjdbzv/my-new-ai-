import type {
  Conversation,
  Folder,
  ResponseStyle,
  RolePreset,
  SafetyProfile,
  ThemeMode,
} from "@/src/types/chat";

const CONVERSATIONS_KEY = "clarity_conversations_v1";
const FOLDERS_KEY = "clarity_folders_v1";
const SETTINGS_KEY = "clarity_settings_v1";
const THEME_KEY = "clarity_theme_v1";

export interface UserPreferences {
  model: string;
  style: ResponseStyle;
  safetyProfile: SafetyProfile;
  voice: string;
  rolePreset: RolePreset;
  customInstructions: string;
  webSearch: boolean;
  autoSpeak: boolean;
}

export function loadConversations(): Conversation[] {
  try {
    const raw = window.localStorage.getItem(CONVERSATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((conv: Conversation) => ({
      ...conv,
      pinned: Boolean(conv.pinned),
      folderId: conv.folderId ?? null,
      messages: Array.isArray(conv.messages)
        ? conv.messages.map((m) => ({ ...m, streaming: false }))
        : [],
    }));
  } catch {
    return [];
  }
}

export function saveConversations(conversations: Conversation[]): void {
  try {
    // Strip large inline base64 previews from persisted storage to stay well under localStorage quota
    const sanitized = conversations.slice(0, 80).map((conv) => ({
      ...conv,
      messages: conv.messages.map((msg) => ({
        ...msg,
        streaming: false,
        attachments: msg.attachments?.map((att) => ({
          ...att,
          previewUrl:
            att.previewUrl && att.previewUrl.length < 180_000 ? att.previewUrl : undefined,
        })),
      })),
    }));
    window.localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(sanitized));
  } catch {
    // Gracefully skip persistence if storage quota is full
  }
}

export function loadFolders(): Folder[] {
  try {
    const raw = window.localStorage.getItem(FOLDERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveFolders(folders: Folder[]): void {
  try {
    window.localStorage.setItem(FOLDERS_KEY, JSON.stringify(folders.slice(0, 30)));
  } catch {
    // Ignore storage errors
  }
}

const VALID_VOICES = new Set(["Zephyr", "Kore", "Puck", "Charon", "Fenrir"]);
const VALID_PRESETS = new Set<RolePreset>(["general", "tutor", "editor", "reviewer"]);

export function loadPreferences(): UserPreferences {
  const defaults: UserPreferences = {
    model: "gemini-helium",
    style: "balanced",
    safetyProfile: "standard",
    voice: "Zephyr",
    rolePreset: "general",
    customInstructions: "",
    webSearch: false,
    autoSpeak: false,
  };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      model:
        parsed.model === "gemini-3.5-flash-lite" || parsed.model === "gemini-helium"
          ? parsed.model
          : defaults.model,
      style:
        parsed.style === "concise" || parsed.style === "detailed" || parsed.style === "balanced"
          ? parsed.style
          : defaults.style,
      safetyProfile:
        parsed.safetyProfile === "educational" || parsed.safetyProfile === "standard"
          ? parsed.safetyProfile
          : defaults.safetyProfile,
      voice:
        typeof parsed.voice === "string" && VALID_VOICES.has(parsed.voice)
          ? parsed.voice
          : defaults.voice,
      rolePreset:
        parsed.rolePreset && VALID_PRESETS.has(parsed.rolePreset)
          ? parsed.rolePreset
          : defaults.rolePreset,
      customInstructions:
        typeof parsed.customInstructions === "string"
          ? parsed.customInstructions.slice(0, 600)
          : "",
      webSearch: Boolean(parsed.webSearch),
      autoSpeak: Boolean(parsed.autoSpeak),
    };
  } catch {
    return defaults;
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

export function loadTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") return saved;
    if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) return "dark";
  } catch {
    // Ignore storage errors
  }
  return "light";
}

export function saveTheme(theme: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}

export function formatConversationMarkdown(conv: Conversation): string {
  const lines: string[] = [`# ${conv.title}`, ""];
  for (const msg of conv.messages) {
    lines.push(msg.role === "user" ? "## You" : "## Clarity", "");
    if (msg.blocked) {
      lines.push(`> **Request declined (${msg.blocked.category}):** ${msg.blocked.reason}`, "");
      if (msg.blocked.safeAlternative) {
        lines.push(`> ${msg.blocked.safeAlternative}`, "");
      }
    } else if (msg.error) {
      lines.push(`> *Error:* ${msg.error}`, "");
    } else {
      lines.push(msg.content, "");
      if (msg.sources && msg.sources.length > 0) {
        lines.push("**Sources:**");
        for (const s of msg.sources) {
          lines.push(`- [${s.title}](${s.url})`);
        }
        lines.push("");
      }
    }
  }
  return lines.join("\n");
}

export function groupLabelForTimestamp(ts: number): string {
  const now = new Date();
  const date = new Date(ts);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 86_400_000;
  const sevenDaysAgo = startOfToday - 6 * 86_400_000;

  if (ts >= startOfToday) return "Today";
  if (ts >= startOfYesterday) return "Yesterday";
  if (ts >= sevenDaysAgo) return "Past 7 days";
  return date.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}
