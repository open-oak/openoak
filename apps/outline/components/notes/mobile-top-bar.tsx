"use client";

import type { MouseEvent } from "react";
import { Menu } from "lucide-react";
import { cn } from "@/lib/utils";
import { type SaveState } from "@/lib/notes-view";
import type { FolderItem, NoteItem } from "@/lib/types";
import { HeaderActionsMenu, type NoteMenuActions } from "./header-actions-menu";

export function MobileTopBar({
  selectedNote,
  saveState,
  onOpenSidebar,
  onOpenAppearance,
  onOpenAiEdits,
  folders,
  onMoveToFolder,
  onDownload,
  onCopy,
  onFoldAll,
  onDelete,
}: NoteMenuActions & {
  selectedNote: NoteItem | null;
  saveState: SaveState;
  onOpenAiEdits?: (noteId: string, trigger: HTMLButtonElement | null) => void;
  onOpenSidebar: (event: MouseEvent<HTMLButtonElement>) => void;
  onOpenAppearance: (anchor: { top: number; right: number } | null) => void;
  folders: FolderItem[];
  onDownload?: (format: "md" | "opml") => void;
  onMoveToFolder: (noteId: string, folderId: string | null) => void | Promise<void>;
}) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border/60 px-3 md:hidden">
      <button className="notes-icon-button" type="button" onClick={onOpenSidebar} aria-label="Open OpenOutline navigation">
        <Menu className="size-5" />
      </button>
      <div className="min-w-0 flex-1">
        {!selectedNote && <p className="truncate text-sm font-semibold">OpenOutline</p>}
        <p
          role="status"
          aria-live="polite"
          className={cn("text-[11px]", saveState === "error" ? "font-semibold text-red-700 dark:text-red-300" : "text-muted-foreground")}
        >
          {saveState === "saving" ? "Saving" : saveState === "error" ? "Not saved" : "Saved"}
        </p>
      </div>
      <HeaderActionsMenu onOpenAiEdits={onOpenAiEdits} onOpenAppearance={onOpenAppearance} note={selectedNote} folders={folders} onMoveToFolder={onMoveToFolder} onDownload={onDownload} onCopy={onCopy} onFoldAll={onFoldAll} onDelete={onDelete} />
    </header>
  );
}
