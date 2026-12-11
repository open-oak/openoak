"use client";

import { SaveStatus, type SaveState } from "@openoak/shared/chrome/save-status";
import { cn } from "@openoak/shared/lib/utils";
import { HeaderActionsMenu, type NoteMenuActions } from "./header-actions-menu";
import type { FolderItem, NoteItem } from "@/lib/types";

export function DesktopNoteActions({
  saveState,
  showSaveStatus = true,
  onOpenAppearance,
  onOpenAiEdits,
  note,
  folders,
  onMoveToFolder,
  onDownload,
  className,
  onCopy,
  onFoldAll,
  onDelete,
}: NoteMenuActions & {
  saveState: SaveState;
  showSaveStatus?: boolean;
  onOpenAiEdits?: (noteId: string, trigger: HTMLButtonElement | null) => void;
  onOpenAppearance: (anchor: { top: number; right: number } | null) => void;
  note?: NoteItem | null;
  folders?: FolderItem[];
  onDownload?: (format: "md" | "opml") => void;
  onMoveToFolder?: (noteId: string, folderId: string | null) => void | Promise<void>;
  className?: string;
}) {
  return (
    <div className={cn("flex shrink-0 items-center gap-2", className)}>
      {showSaveStatus && <SaveStatus state={saveState} className="h-11 rounded-xl bg-card" />}
      <HeaderActionsMenu
        onOpenAppearance={onOpenAppearance} onOpenAiEdits={onOpenAiEdits}
        note={note}
        folders={folders}
        onMoveToFolder={onMoveToFolder} onDownload={onDownload}
        onCopy={onCopy} onFoldAll={onFoldAll}
        onDelete={onDelete}
        triggerClassName="rounded-xl bg-card"
      />
    </div>
  );
}
