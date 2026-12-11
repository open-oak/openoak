"use client";

import { FileText, Folder, MoreVertical, Paintbrush } from "lucide-react";
import { useRef, useState } from "react";
import { ActionsMenu, type ActionsMenuGroup } from "@openoak/shared/chrome/actions-menu";
import { Button } from "@openoak/shared/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@openoak/shared/ui/dialog";
import { formatDate, statisticTextFromNoteBody, wordCount } from "@/lib/notes-view";
import { cn } from "@openoak/shared/lib/utils";
import type { FolderItem, NoteItem } from "@/lib/types";

export interface NoteMenuActions {
  onCopy?: () => void;
  onFoldAll?: (collapse: boolean) => void;
  onDelete?: (note: NoteItem) => void;
}

const shortcuts = [
  ["Bold, italic, underline", "Ctrl/Cmd+B, Ctrl/Cmd+I, Ctrl/Cmd+U"],
  ["Bulleted, numbered, checklist", "Ctrl/Cmd+Shift+8, 7, or 9"],
  ["Indent or outdent a list item", "Tab or Shift+Tab"],
  ["Add or edit a link", "Ctrl/Cmd+K"],
  ["Toggle section at caret", "Ctrl/Cmd+."],
  ["Undo or redo", "Ctrl/Cmd+Z or Ctrl/Cmd+Shift+Z"],
  ["New note", "Ctrl/Cmd+Alt+N"],
  ["Search notes", "Ctrl/Cmd+Alt+F"],
];

export function HeaderActionsMenu({
  onOpenAppearance,
  note,
  folders,
  onMoveToFolder,
  onDownload,
  onOpenAiEdits,
  onCopy,
  onFoldAll,
  onDelete,
  triggerClassName,
}: NoteMenuActions & {
  onOpenAppearance: (anchor: { top: number; right: number } | null) => void;
  note?: NoteItem | null;
  folders?: FolderItem[];
  onOpenAiEdits?: (noteId: string, trigger: HTMLButtonElement | null) => void;
  onDownload?: (format: "md" | "opml") => void;
  onMoveToFolder?: (noteId: string, folderId: string | null) => void | Promise<void>;
  triggerClassName?: string;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [info, setInfo] = useState<"Details" | "Keyboard shortcuts" | null>(null);

  function openAppearance() {
    const rect = triggerRef.current?.getBoundingClientRect();
    window.setTimeout(() => onOpenAppearance(rect ? { top: rect.bottom, right: window.innerWidth - rect.right } : null), 0);
  }

  function showInfo(view: NonNullable<typeof info>) {
    window.setTimeout(() => setInfo(view), 0);
  }

  const groups: ActionsMenuGroup[] = [
    { id: "appearance", items: [{ label: "Theme & background", icon: <Paintbrush />, onSelect: openAppearance }] },
    {
      id: "note",
      items: [
        ...(note && onOpenAiEdits ? [{
          label: "AI edits",
          onSelect: () => window.setTimeout(() => onOpenAiEdits(note.id, triggerRef.current), 0),
        }] : []),
        ...(note && onCopy ? [{ label: "Copy note", onSelect: onCopy }] : []),
        ...(note && onFoldAll ? [
          { label: "Collapse all", onSelect: () => onFoldAll(true) },
          { label: "Expand all", onSelect: () => onFoldAll(false) },
        ] : []),
        ...(note ? [{ label: "Details", onSelect: () => showInfo("Details") }] : []),
        { label: "Keyboard shortcuts", onSelect: () => showInfo("Keyboard shortcuts") },
        ...(note && onDownload ? [
          { label: "Download Markdown", onSelect: () => onDownload("md") },
          { label: "Download OPML", onSelect: () => onDownload("opml") },
        ] : []),
      ],
    },
    ...(note && onMoveToFolder ? [{
      id: "move",
      label: "Move to",
      items: [{ id: null, name: "Unsorted notes" }, ...(folders ?? [])].map(({ id, name }) => ({
        label: name,
        icon: id === null ? <FileText /> : <Folder />,
        active: note.folderId === id,
        onSelect: () => { if (note.folderId !== id) void onMoveToFolder(note.id, id); },
      })),
    }] : []),
    ...(note && onDelete ? [{
      id: "delete",
      items: [{ label: "Delete note", destructive: true, onSelect: () => window.setTimeout(() => onDelete(note), 0) }],
    }] : []),
  ];

  const details = info === "Details" && note ? [
    ["Words", String(wordCount(note.body ?? ""))],
    ["Characters", String(statisticTextFromNoteBody(note.body ?? "").length)],
    ["Created", formatDate(note.createdAt)],
    ["Updated", formatDate(note.updatedAt)],
  ] : shortcuts;

  return (
    <>
      <ActionsMenu
        label="Note options"
        trigger={
          <Button ref={triggerRef} type="button" variant="ghost" size="icon-touch" className={cn("size-11", triggerClassName)} aria-label="Note options">
            <MoreVertical className="size-5" />
          </Button>
        }
        groups={groups}
      />
      <Dialog open={info !== null} onOpenChange={(open) => { if (!open) setInfo(null); }}>
        <DialogContent
          aria-describedby={undefined}
          className="max-h-[80dvh] overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            triggerRef.current?.focus();
          }}
        >
          <DialogTitle>{info}</DialogTitle>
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
