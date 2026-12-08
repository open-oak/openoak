"use client";

import { Check, FileText, Folder, MoreVertical, Paintbrush } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { SheetHandle, SheetMenuScrollArea, bottomSheetContentClass } from "@/components/sheet-menu";
import { useIsMobile } from "@/hooks/use-mobile";
import { formatDate, statisticTextFromNoteBody, wordCount } from "@/lib/notes-view";
import { cn } from "@/lib/utils";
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
  const isMobile = useIsMobile();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const openAppearance = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    setSheetOpen(false);
    window.setTimeout(() => {
      onOpenAppearance(rect ? { top: rect.bottom, right: window.innerWidth - rect.right } : null);
    }, 0);
  };

  const move = (folderId: string | null) => {
    if (!note || !onMoveToFolder || note.folderId === folderId) return;
    setSheetOpen(false);
    void onMoveToFolder(note.id, folderId);
  };

  const openAiEdits = () => {
    if (!note || !onOpenAiEdits) return;
    const trigger = triggerRef.current;
    setSheetOpen(false);
    window.setTimeout(() => onOpenAiEdits(note.id, trigger), 0);
  };

  const downloads = [
    { format: "md", label: "Download Markdown" },
    { format: "opml", label: "Download OPML" },
  ] as const;

  const [info, setInfo] = useState<"Details" | "Keyboard shortcuts" | null>(null);
  const items = [
    ...(note && onCopy ? [{ label: "Copy note", run: onCopy }] : []),
    ...(note && onFoldAll ? [
      { label: "Collapse all", run: () => onFoldAll(true) },
      { label: "Expand all", run: () => onFoldAll(false) },
    ] : []),
    ...(note ? [{ label: "Details", run: () => setInfo("Details") }] : []),
    { label: "Keyboard shortcuts", run: () => setInfo("Keyboard shortcuts") },
    ...(note && onDelete ? [{ label: "Delete note", run: () => onDelete(note) }] : []),
  ];

  const details = info === "Details" && note ? [
    ["Words", String(wordCount(note.body ?? ""))],
    ["Characters", String(statisticTextFromNoteBody(note.body ?? "").length)],
    ["Created", formatDate(note.createdAt)],
    ["Updated", formatDate(note.updatedAt)],
  ] : shortcuts;

  const infoDialog = (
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
  );

  if (isMobile) {
    return (
      <>
        <Button ref={triggerRef} variant="ghost" size="icon" className={cn("size-11", triggerClassName)} onClick={() => setSheetOpen(true)} aria-label="Note options">
          <MoreVertical className="h-5 w-5" />
        </Button>
        <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
          <SheetContent onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!info && document.activeElement === document.body) triggerRef.current?.focus();
          }} aria-describedby={undefined} side="bottom" showCloseButton={false} overlayClassName="!bg-transparent" className={bottomSheetContentClass("!bg-[var(--notes-panel-solid)]")}>
            <SheetTitle className="sr-only">Note options</SheetTitle>
            <SheetHandle />
            <SheetMenuScrollArea>
              <p className="px-6 pb-1 pt-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Appearance</p>
              <button type="button" className="flex w-full items-center gap-3 px-6 py-3 text-left text-sm font-medium hover:bg-accent" onClick={openAppearance}>
                <Paintbrush className="h-4 w-4" />
                Theme &amp; background
              </button>
              {note && onOpenAiEdits && (
                <button type="button" className="flex min-h-11 w-full px-6 py-3 text-left text-sm font-medium hover:bg-accent" onClick={openAiEdits}>
                  AI edits
                </button>
              )}
              {items.map(({ label, run }) => (
                <button key={label} type="button" className="flex min-h-11 w-full px-6 py-3 text-left text-sm font-medium hover:bg-accent" onClick={() => { setSheetOpen(false); run(); }}>
                  {label}
                </button>
              ))}
              {note && onDownload && downloads.map(({ format, label }) => (
                <button key={format} type="button" className="flex w-full px-6 py-3 text-left text-sm font-medium hover:bg-accent" onClick={() => { setSheetOpen(false); onDownload(format); }}>
                  {label}
                </button>
              ))}
              {note && onMoveToFolder && (
                <>
                  <p className="px-6 pb-1 pt-5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Move to</p>
                  <button type="button" className="flex w-full items-center gap-3 px-6 py-3 text-left text-sm font-medium hover:bg-accent" onClick={() => move(null)}>
                    <FileText className="h-4 w-4" /><span className="min-w-0 flex-1">Unsorted Notes</span>{note.folderId === null && <Check className="h-4 w-4" />}
                  </button>
                  {(folders ?? []).map((folder) => (
                    <button key={folder.id} type="button" className="flex w-full items-center gap-3 px-6 py-3 text-left text-sm font-medium hover:bg-accent" onClick={() => move(folder.id)}>
                      <Folder className="h-4 w-4" /><span className="min-w-0 flex-1 truncate">{folder.name}</span>{note.folderId === folder.id && <Check className="h-4 w-4" />}
                    </button>
                  ))}
                </>
              )}
            </SheetMenuScrollArea>
          </SheetContent>
        </Sheet>
        {infoDialog}
      </>
    );
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button ref={triggerRef} variant="ghost" size="icon" className={cn("h-9 w-9", triggerClassName)} aria-label="Note options">
            <MoreVertical className="h-5 w-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56" onCloseAutoFocus={(event) => { if (info) event.preventDefault(); }}>
          <DropdownMenuLabel>Appearance</DropdownMenuLabel>
          <DropdownMenuItem onClick={openAppearance}>
            <Paintbrush className="h-4 w-4" />
            Theme &amp; background
          </DropdownMenuItem>
          {note && onOpenAiEdits && (
            <DropdownMenuItem onSelect={openAiEdits}>AI edits</DropdownMenuItem>
          )}
          {items.map(({ label, run }) => (
            <DropdownMenuItem key={label} onSelect={run}>{label}</DropdownMenuItem>
          ))}
          {note && onDownload && downloads.map(({ format, label }) => (
            <DropdownMenuItem key={format} onSelect={() => onDownload(format)}>{label}</DropdownMenuItem>
          ))}
          {note && onMoveToFolder && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Move to</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => move(null)}>
                <FileText className="h-4 w-4" /><span className="min-w-0 flex-1">Unsorted Notes</span>{note.folderId === null && <Check className="h-4 w-4" />}
              </DropdownMenuItem>
              {(folders ?? []).map((folder) => (
                <DropdownMenuItem key={folder.id} onSelect={() => move(folder.id)}>
                  <Folder className="h-4 w-4" /><span className="min-w-0 flex-1 truncate">{folder.name}</span>{note.folderId === folder.id && <Check className="h-4 w-4" />}
                </DropdownMenuItem>
              ))}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
    {infoDialog}
    </>
  );
}
