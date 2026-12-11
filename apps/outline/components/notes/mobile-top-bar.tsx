"use client";

import type { MouseEvent } from "react";
import { Menu } from "lucide-react";
import { SaveStatus, type SaveState } from "@openoak/shared/chrome/save-status";
import { Button } from "@openoak/shared/ui/button";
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
      <Button variant="ghost" size="icon-touch" className="size-11" type="button" onClick={onOpenSidebar} aria-label="Open OpenOutline navigation">
        <Menu className="size-5" />
      </Button>
      <div className="min-w-0 flex-1">
        {!selectedNote && <p className="truncate text-sm font-semibold">OpenOutline</p>}
        {selectedNote && <SaveStatus state={saveState} variant="compact" />}
      </div>
      <HeaderActionsMenu onOpenAiEdits={onOpenAiEdits} onOpenAppearance={onOpenAppearance} note={selectedNote} folders={folders} onMoveToFolder={onMoveToFolder} onDownload={onDownload} onCopy={onCopy} onFoldAll={onFoldAll} onDelete={onDelete} />
    </header>
  );
}
