import React, { useMemo, useState } from "react";
import {
  Check,
  Folder as FolderIcon,
  FolderPlus,
  Moon,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import type { Conversation, Folder, ThemeMode } from "@/src/types/chat";
import { groupLabelForTimestamp } from "@/src/lib/storage";
import { PWAInstallButton } from "@/src/components/PWAInstallButton";

interface SidebarProps {
  open: boolean;
  onCloseMobile: () => void;
  conversations: Conversation[];
  folders: Folder[];
  selectedFolderId: string | null;
  onSelectFolder: (folderId: string | null) => void;
  onCreateFolder: (name: string) => void;
  onRenameFolder: (id: string, name: string) => void;
  onDeleteFolder: (id: string) => void;
  onMoveToFolder: (convId: string, folderId: string | null) => void;
  onTogglePin: (convId: string) => void;
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onOpenSafety: () => void;
  onOpenInstructions: () => void;
  hasCustomInstructions: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export function Sidebar({
  open,
  onCloseMobile,
  conversations,
  folders,
  selectedFolderId,
  onSelectFolder,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onMoveToFolder,
  onTogglePin,
  activeId,
  onSelect,
  onNewChat,
  onRename,
  onDelete,
  onOpenSafety,
  onOpenInstructions,
  hasCustomInstructions,
  theme,
  onToggleTheme,
}: SidebarProps) {
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");

  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [draftFolderName, setDraftFolderName] = useState("");
  const [movingConvId, setMovingConvId] = useState<string | null>(null);

  const folderCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of conversations) {
      if (c.folderId) {
        map.set(c.folderId, (map.get(c.folderId) ?? 0) + 1);
      }
    }
    return map;
  }, [conversations]);

  const { pinned, grouped } = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = conversations
      .filter((c) => {
        if (selectedFolderId !== null && c.folderId !== selectedFolderId) {
          return false;
        }
        if (!query) return true;
        if (c.title.toLowerCase().includes(query)) return true;
        return c.messages.some((m) => m.content.toLowerCase().includes(query));
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);

    const pinnedItems = filtered.filter((c) => c.pinned);
    const regularItems = filtered.filter((c) => !c.pinned);

    const groups: Array<{ label: string; items: Conversation[] }> = [];
    for (const conv of regularItems) {
      const label = groupLabelForTimestamp(conv.updatedAt);
      const existing = groups.find((g) => g.label === label);
      if (existing) {
        existing.items.push(conv);
      } else {
        groups.push({ label, items: [conv] });
      }
    }
    return { pinned: pinnedItems, grouped: groups };
  }, [conversations, search, selectedFolderId]);

  const commitRename = (id: string) => {
    const cleaned = draftTitle.trim();
    if (cleaned) onRename(id, cleaned.slice(0, 64));
    setEditingId(null);
  };

  const commitNewFolder = () => {
    const cleaned = newFolderName.trim();
    if (cleaned) onCreateFolder(cleaned.slice(0, 32));
    setNewFolderName("");
    setCreatingFolder(false);
  };

  const commitRenameFolder = (id: string) => {
    const cleaned = draftFolderName.trim();
    if (cleaned) onRenameFolder(id, cleaned.slice(0, 32));
    setEditingFolderId(null);
  };

  const renderConversationRow = (conv: Conversation) => {
    const isActive = conv.id === activeId;
    const isEditing = editingId === conv.id;
    const isMoving = movingConvId === conv.id;

    return (
      <div key={conv.id} className="space-y-1">
        <div
          className={`group flex items-center gap-1 rounded-lg px-2.5 py-2 text-sm transition-colors ${
            isActive
              ? "bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-slate-50 font-medium"
              : "text-slate-700 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800/60"
          }`}
        >
          {isEditing ? (
            <form
              className="flex items-center gap-1 w-full"
              onSubmit={(e) => {
                e.preventDefault();
                commitRename(conv.id);
              }}
            >
              <input
                type="text"
                autoFocus
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setEditingId(null);
                }}
                onBlur={() => commitRename(conv.id)}
                className="flex-1 min-w-0 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-0.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                aria-label="Save title"
                className="p-1 text-emerald-600 dark:text-emerald-400"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  onSelect(conv.id);
                  onCloseMobile();
                }}
                className="flex-1 min-w-0 text-left truncate text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
              >
                {conv.title}
              </button>
              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onTogglePin(conv.id);
                  }}
                  aria-label={conv.pinned ? "Unpin chat" : "Pin chat"}
                  title={conv.pinned ? "Unpin" : "Pin"}
                  className="p-1 rounded text-slate-500 hover:text-blue-700 dark:text-slate-400 dark:hover:text-blue-400"
                >
                  {conv.pinned ? (
                    <PinOff className="w-3.5 h-3.5" />
                  ) : (
                    <Pin className="w-3.5 h-3.5" />
                  )}
                </button>
                {folders.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMovingConvId(isMoving ? null : conv.id);
                    }}
                    aria-label="Move to folder"
                    title="Move to folder"
                    className="p-1 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                  >
                    <FolderIcon className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingId(conv.id);
                    setDraftTitle(conv.title);
                  }}
                  aria-label="Rename chat"
                  title="Rename"
                  className="p-1 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(conv.id);
                  }}
                  aria-label="Delete chat"
                  title="Delete"
                  className="p-1 rounded text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}
        </div>

        {isMoving && folders.length > 0 && (
          <div className="mx-2 px-2 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
            <label className="block text-[11px] text-slate-500 dark:text-slate-400">
              Folder
            </label>
            <select
              autoFocus
              aria-label="Assign chat to folder"
              value={conv.folderId ?? ""}
              onChange={(e) => {
                onMoveToFolder(conv.id, e.target.value || null);
                setMovingConvId(null);
              }}
              onBlur={() => setMovingConvId(null)}
              className="w-full text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">No folder</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/35 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Conversation history"
        className={`${
          open
            ? "translate-x-0 lg:w-[272px]"
            : "-translate-x-full lg:w-0 lg:border-r-0 lg:overflow-hidden"
        } fixed lg:static inset-y-0 left-0 z-40 w-[272px] shrink-0 h-full flex flex-col bg-slate-50 dark:bg-slate-900/95 border-r border-slate-200 dark:border-slate-800 transition-transform lg:transition-none duration-200 ease-out`}
      >
        <div className="w-[272px] h-full flex flex-col">
          <div className="flex items-center justify-between px-4 h-14 shrink-0">
            <button
              type="button"
              onClick={() => {
                onSelectFolder(null);
                onNewChat();
              }}
              className="font-editorial text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
            >
              Clarity
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close sidebar"
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="px-3 pb-3 space-y-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                onNewChat();
                onCloseMobile();
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 text-sm font-medium hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              New chat
            </button>

            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search chats"
                aria-label="Search conversations"
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-2 py-1 space-y-4">
            {/* Folders section */}
            <div className="space-y-0.5">
              <div className="flex items-center justify-between px-3 py-1">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Folders
                </span>
                <button
                  type="button"
                  onClick={() => setCreatingFolder((v) => !v)}
                  title="New folder"
                  aria-label="New folder"
                  className="p-0.5 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                </button>
              </div>

              {creatingFolder && (
                <form
                  className="px-2 pb-1 flex items-center gap-1"
                  onSubmit={(e) => {
                    e.preventDefault();
                    commitNewFolder();
                  }}
                >
                  <input
                    type="text"
                    autoFocus
                    placeholder="Folder name"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setCreatingFolder(false);
                        setNewFolderName("");
                      }
                    }}
                    className="flex-1 min-w-0 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="submit"
                    aria-label="Create folder"
                    className="p-1 rounded text-emerald-600 dark:text-emerald-400 hover:bg-slate-200/60 dark:hover:bg-slate-800"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </form>
              )}

              <button
                type="button"
                onClick={() => onSelectFolder(null)}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                  selectedFolderId === null
                    ? "bg-slate-200/70 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100 font-medium"
                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-200/40 dark:hover:bg-slate-800/50"
                }`}
              >
                <span className="truncate">All chats</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {conversations.length}
                </span>
              </button>

              {folders.map((folder) => {
                const isSelected = selectedFolderId === folder.id;
                const isEditingFolder = editingFolderId === folder.id;
                const count = folderCounts.get(folder.id) ?? 0;

                return (
                  <div
                    key={folder.id}
                    className={`group flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                      isSelected
                        ? "bg-slate-200/70 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100 font-medium"
                        : "text-slate-600 dark:text-slate-400 hover:bg-slate-200/40 dark:hover:bg-slate-800/50"
                    }`}
                  >
                    {isEditingFolder ? (
                      <form
                        className="flex items-center gap-1 w-full"
                        onSubmit={(e) => {
                          e.preventDefault();
                          commitRenameFolder(folder.id);
                        }}
                      >
                        <input
                          type="text"
                          autoFocus
                          value={draftFolderName}
                          onChange={(e) => setDraftFolderName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") setEditingFolderId(null);
                          }}
                          onBlur={() => commitRenameFolder(folder.id)}
                          className="flex-1 min-w-0 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                        <button type="submit" aria-label="Save folder name" className="p-0.5 text-emerald-600">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    ) : (
                      <>
                        <FolderIcon className="w-3.5 h-3.5 shrink-0 opacity-75" aria-hidden="true" />
                        <button
                          type="button"
                          onClick={() => onSelectFolder(folder.id)}
                          className="flex-1 min-w-0 text-left truncate"
                        >
                          {folder.name}
                        </button>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums group-hover:hidden">
                          {count}
                        </span>
                        <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingFolderId(folder.id);
                              setDraftFolderName(folder.name);
                            }}
                            aria-label="Rename folder"
                            className="p-0.5 rounded hover:text-slate-900 dark:hover:text-slate-100"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteFolder(folder.id);
                            }}
                            aria-label="Delete folder"
                            className="p-0.5 rounded hover:text-red-600 dark:hover:text-red-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Pinned section */}
            {pinned.length > 0 && (
              <div className="space-y-0.5">
                <div className="px-3 py-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                  Pinned
                </div>
                {pinned.map(renderConversationRow)}
              </div>
            )}

            {/* History groups */}
            {grouped.length === 0 && pinned.length === 0 ? (
              <p className="px-3 py-6 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {search.trim()
                  ? "No chats match your search."
                  : selectedFolderId
                  ? "No chats in this folder yet."
                  : "Your conversations will appear here."}
              </p>
            ) : (
              grouped.map((group) => (
                <div key={group.label} className="space-y-0.5">
                  <div className="px-3 py-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                    {group.label}
                  </div>
                  {group.items.map(renderConversationRow)}
                </div>
              ))
            )}
          </div>

          <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1 shrink-0">
            <PWAInstallButton variant="sidebar" />
            <button
              type="button"
              onClick={() => {
                onOpenInstructions();
                onCloseMobile();
              }}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <span className="inline-flex items-center gap-2.5 truncate">
                <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
                Custom instructions
              </span>
              {hasCustomInstructions && (
                <span className="text-[11px] text-blue-700 dark:text-blue-400 shrink-0">
                  On
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenSafety();
                onCloseMobile();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
              Safety boundaries
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              {theme === "dark" ? (
                <>
                  <Sun className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Light appearance
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Dark appearance
                </>
              )}
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
