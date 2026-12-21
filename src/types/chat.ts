export type ResponseStyle = "concise" | "balanced" | "detailed";
export type SafetyProfile = "standard" | "educational";
export type RolePreset = "general" | "tutor" | "editor" | "reviewer";
export type ThemeMode = "light" | "dark";

export interface SourceCitation {
  url: string;
  title: string;
}

export interface Folder {
  id: string;
  name: string;
  createdAt: number;
}

export interface Attachment {
  id: string;
  name: string;
  kind: "image" | "text";
  mimeType: string;
  data: string; // base64 (without data URI prefix) for image, UTF-8 text for text
  previewUrl?: string; // data URL for displaying image thumbnails in chat
  sizeBytes: number;
}

export interface BlockedNotice {
  category: string;
  reason: string;
  safeAlternative: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  attachments?: Array<{
    id: string;
    name: string;
    kind: "image" | "text";
    mimeType: string;
    previewUrl?: string;
    sizeBytes: number;
  }>;
  sources?: SourceCitation[];
  webSearched?: boolean;
  blocked?: BlockedNotice;
  error?: string;
  model?: string;
  streaming?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
  folderId?: string | null;
  messages: ChatMessage[];
}

export interface ArtifactItem {
  id: string;
  title: string;
  language: string;
  code: string;
  messageId: string;
  createdAt: number;
}

export interface PolicyItem {
  id: string;
  title: string;
  description: string;
  examples: string;
}

export interface ModelOption {
  id: string;
  label: string;
  detail: string;
}

export interface VoiceOption {
  id: string;
  label: string;
  detail: string;
}

export interface PoliciesResponse {
  allowed: PolicyItem[];
  restricted: PolicyItem[];
  models: ModelOption[];
  voices?: VoiceOption[];
}

export interface VoiceTranscriptEntry {
  role: "user" | "assistant";
  content: string;
  createdAt: number;
}
