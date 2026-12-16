"use client";

import { FileText, Folder, MoreHorizontal } from "lucide-react";
import { useRef, useState } from "react";
import { ActionsMenu, type ActionsMenuGroup } from "@openoak/shared/chrome/actions-menu";
import { Button } from "@openoak/shared/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@openoak/shared/ui/dialog";
import { formatDate, statisticTextFromNoteBody, wordCount } from "@/lib/notes-view";
import { cn } from "@openoak/shared/lib/utils";
import type { FolderItem, NoteItem } from "@/lib/types";

export interface NoteMenuActions {
  onCopy?: () => void;
  onDelete?: (note: NoteItem) => void;
}

export const KEYBOARD_SHORTCUTS = [
  ["Bold, italic, underline", "Ctrl/Cmd+B, Ctrl/Cmd+I, Ctrl/Cmd+U"],
  ["Bulleted, numbered, checklist", "Ctrl/Cmd+Shift+8, 7, or 9"],
  ["Indent or outdent a list item", "Tab or Shift+Tab"],
  ["Add or edit a link", "Ctrl/Cmd+K"],
  ["Toggle section at caret", "Ctrl/Cmd+."],
  ["Undo or redo", "Ctrl/Cmd+Z or Ctrl/Cmd+Shift+Z"],
  ["Open a note by name", "Ctrl/Cmd+P"],
  ["New note", "Ctrl/Cmd+Alt+N"],
  ["Search notes", "Ctrl/Cmd+Alt+F"],
];

/** Actions for the open note. App-wide settings live in Settings. */
export function HeaderActionsMenu({
  note,
  folders,
  onMoveToFolder,
  onDownload,
  onOpenAiEdits,
  onCopy,
  onDelete,
  triggerClassName,
}: NoteMenuActions & {
  note: NoteItem;
  folders?: FolderItem[];
  onOpenAiEdits?: (noteId: string, trigger: HTMLButtonElement | null) => void;
  onDownload?: (format: "md" | "opml") => void;
  onMoveToFolder?: (noteId: string, folderId: string | null) => void | Promise<void>;
  triggerClassName?: string;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const groups: ActionsMenuGroup[] = [
    {
      id: "note",
      items: [
        ...(onMoveToFolder ? [{
          label: "Move to",
          groups: [{
            id: "folders",
            items: [{ id: null, name: "Unsorted notes" }, ...(folders ?? [])].map(({ id, name }) => ({
              label: name,
              icon: id === null ? <FileText /> : <Folder />,
              active: note.folderId === id,
              onSelect: () => { if (note.folderId !== id) void onMoveToFolder(note.id, id); },
            })),
          }],
        }] : []),
        ...(onCopy ? [{ label: "Copy as Markdown", onSelect: onCopy }] : []),
        ...(onDownload ? [{
          label: "Download",
          groups: [{
            id: "formats",
            items: [
              { label: "Download Markdown", onSelect: () => onDownload("md") },
              { label: "Download OPML", onSelect: () => onDownload("opml") },
            ],
          }],
        }] : []),
        ...(onOpenAiEdits ? [{
          label: "AI edits",
          onSelect: () => window.setTimeout(() => onOpenAiEdits(note.id, triggerRef.current), 0),
        }] : []),
        { label: "Details", onSelect: () => window.setTimeout(() => setDetailsOpen(true), 0) },
      ],
    },
    ...(onDelete ? [{
      id: "delete",
      items: [{ label: "Delete note", destructive: true, onSelect: () => window.setTimeout(() => onDelete(note), 0) }],
    }] : []),
  ];

  const details = [
    ["Words", String(wordCount(note.body ?? ""))],
    ["Characters", String(statisticTextFromNoteBody(note.body ?? "").length)],
    ["Created", formatDate(note.createdAt)],
    ["Updated", formatDate(note.updatedAt)],
  ];

  return (
    <>
      <ActionsMenu
        label="Note options"
        trigger={
          <Button ref={triggerRef} type="button" variant="ghost" size="icon-touch" className={cn("size-11", triggerClassName)} aria-label="Note options">
            <MoreHorizontal className="size-5" />
          </Button>
        }
        groups={groups}
      />
      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent
          aria-describedby={undefined}
          className="max-h-[80dvh] overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            triggerRef.current?.focus();
          }}
        >
          <DialogTitle>Details</DialogTitle>
          <dl className="grid gap-3">
            {details.map(([label, value]) => (
              <div key={label} className="grid grid-cols-2 gap-3">
                <dt>{label}</dt>
                <dd className="text-muted-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        </DialogContent>
      </Dialog>
    </>
  );
}
