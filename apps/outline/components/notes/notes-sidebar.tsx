"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileText,
  Files,
  Folder,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import { ActionsMenu } from "@openoak/shared/chrome/actions-menu";
import { reorderLiveRegionProps, useKeyboardReorder } from "@openoak/shared/hooks/use-keyboard-reorder";
import { useTouchHold } from "@openoak/shared/hooks/use-touch-hold";
import { Button } from "@openoak/shared/ui/button";
import { Input } from "@openoak/shared/ui/input";
import { cn } from "@openoak/shared/lib/utils";
import { displayTitle, dropEdgeFor, isTempNote, noteExcerpt } from "@/lib/notes-view";
import type { FolderItem, NoteItem } from "@/lib/types";

type FolderEdit =
  | { mode: "create"; value: string }
  | { mode: "rename"; id: string; value: string };

export function NotesSidebar({
  folders,
  allNotesCount,
  unfiledCount,
  selectedFolderId,
  notes,
  totalCount,
  pageIndex,
  selectedId,
  query,
  loading,
  error,
  hasPrevious,
  hasNext,
  reorderEnabled,
  reordering,
  glass,
  collapsed,
  onQueryChange,
  onSelect,
  onSelectFolder,
  onPreviousPage,
  onNextPage,
  onCreate,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolderRequest,
  onMove,
  onDropOnNote,
  onDropOnFolder,
  onOpenSettings,
  onToggleCollapsed,
}: {
  folders: FolderItem[];
  allNotesCount: number;
  unfiledCount: number;
  /** Undefined means All notes, null means Unsorted notes, and a string is a custom folder. */
  selectedFolderId: string | null | undefined;
  notes: NoteItem[];
  totalCount: number;
  pageIndex: number;
  selectedId: string | null;
  query: string;
  loading: boolean;
  error: string | null;
  hasPrevious: boolean;
  hasNext: boolean;
  reorderEnabled: boolean;
  reordering: boolean;
  glass: boolean;
  collapsed: boolean;
  onQueryChange: (value: string) => void;
  onSelect: (id: string) => void;
  onSelectFolder: (folderId: string | null | undefined) => void;
  onPreviousPage: () => void;
  onNextPage: () => void;
  onCreate: () => void;
  onCreateFolder: (name: string) => Promise<string | null>;
  onRenameFolder: (id: string, name: string) => Promise<string | null>;
  onDeleteFolderRequest: (folder: FolderItem) => void;
  onMove: (id: string, direction: -1 | 1) => Promise<{ position: number; total: number } | undefined>;
  onDropOnNote: (sourceId: string, targetId: string) => void;
  onDropOnFolder: (sourceId: string, folderId: string | null) => void;
  onOpenSettings: () => void;
  onToggleCollapsed?: () => void;
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [dropFolderKey, setDropFolderKey] = useState<string | null>(null);
  const [folderEdit, setFolderEdit] = useState<FolderEdit | null>(null);
  const [folderEditError, setFolderEditError] = useState<string | null>(null);
  const [folderEditSaving, setFolderEditSaving] = useState(false);
  const [closedFolder, setClosedFolder] = useState<{ id: string | null; noteId: string | null } | null>(null);
  // The folder that was open before another was selected keeps its rows until its close animation ends.
  const [closingFolder, setClosingFolder] = useState<{ id: string | null; notes: NoteItem[] } | null>(null);
  const [shownFolder, setShownFolder] = useState<{ id: string | null | undefined; notes: NoteItem[] }>({ id: selectedFolderId, notes });
  const contentsId = useId();
  const searchInputId = useId();
  const sidebarRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const filtering = query.trim().length > 0;
  const visibleNotes = filtering || selectedFolderId === undefined
    ? notes
    : notes.filter((note) => note.folderId === selectedFolderId);

  /** The selected folder opens with its notes nested beneath it; selecting it again closes it. */
  function folderExpanded(folderId: string | null) {
    return !collapsed && !filtering && selectedFolderId === folderId && !(closedFolder?.id === folderId && closedFolder.noteId === selectedId);
  }

  if (shownFolder.id !== selectedFolderId || shownFolder.notes !== notes) {
    if (shownFolder.id !== selectedFolderId) {
      const previous = shownFolder.id;
      const wasOpen = previous !== undefined && !collapsed && !filtering && !(closedFolder?.id === previous && closedFolder.noteId === selectedId);
      setClosingFolder(wasOpen && previous !== selectedFolderId
        ? { id: previous, notes: shownFolder.notes.filter((note) => note.folderId === previous) }
        : null);
    }
    setShownFolder({ id: selectedFolderId, notes });
  }

  function selectFolder(folderId: string | null | undefined) {
    if (folderId !== undefined && selectedFolderId === folderId && !filtering && !collapsed) {
      setClosedFolder(folderExpanded(folderId) ? { id: folderId, noteId: selectedId } : null);
      return;
    }
    setClosedFolder(null);
    onSelectFolder(folderId);
  }

  /** The selected folder keeps its notes mounted while closed so opening and closing can animate. */
  function folderContents(folderId: string | null, name: string) {
    const selected = !collapsed && !filtering && selectedFolderId === folderId;
    // Wait for the notes so the opening animation runs on the real height.
    const open = folderExpanded(folderId) && !loading;
    const closing = !selected && closingFolder?.id === folderId ? closingFolder : null;
    const mounted = open || selected || Boolean(closing);
    return (
      <div id={`${contentsId}-${folderId ?? "unfiled"}`} role="region" aria-label={`Notes in ${name}`}
        hidden={!mounted} inert={!open} aria-hidden={open ? undefined : true}
        className="notes-folder-contents" data-open={open}
        onTransitionEnd={(event) => {
          if (closing && event.target === event.currentTarget && event.propertyName === "grid-template-rows") setClosingFolder(null);
        }}>
        <div>{mounted && <div className="pl-5 pb-1">{closing ? renderNotes(true, closing.notes) : renderNotes(true)}</div>}</div>
      </div>
    );
  }

  useEffect(() => {
    if (!folderEdit) return;
    folderInputRef.current?.focus();
    if (folderEdit.mode === "rename") folderInputRef.current?.select();
  }, [folderEdit]);

  const keyboardReorder = useKeyboardReorder<string>((id, direction) => moveByStep(id, direction));

  function moveByStep(id: string, direction: -1 | 1) {
    if (!reorderEnabled || reordering || isTempNote(id)) return;
    void onMove(id, direction).then((result) => {
      if (result) keyboardReorder.announce(result.position, result.total);
    });
  }

  function clearDrag() {
    setDropTargetId(null);
    setDropFolderKey(null);
    setDraggingId(null);
  }

  function hitTest(sourceId: string, { clientX, clientY }: { clientX: number; clientY: number }) {
    const target = document.elementFromPoint(clientX, clientY);
    if (!target || !sidebarRef.current?.contains(target)) return null;

    const noteId = target.closest<HTMLElement>("[data-drop-note]")?.dataset.dropNote;
    if (noteId) {
      return reorderEnabled && !reordering && !isTempNote(noteId) && dropEdgeFor(notes, sourceId, noteId)
        ? { type: "note" as const, id: noteId } : null;
    }

    const key = target.closest<HTMLElement>("[data-drop-folder]")?.dataset.dropFolder;
    if (key === "unfiled") return { type: "folder" as const, key, id: null };
    if (key) return { type: "folder" as const, key, id: key };
    return null;
  }

  const holdPropsFor = useTouchHold<string>({
    onActivate: setDraggingId,
    onMove: (id, point) => {
      const target = hitTest(id, point);
      setDropTargetId(target?.type === "note" ? target.id : null);
      setDropFolderKey(target?.type === "folder" ? target.key : null);
    },
    onDrop: (id, point) => {
      const target = hitTest(id, point);
      clearDrag();
      if (target?.type === "note") onDropOnNote(id, target.id);
      if (target?.type === "folder") onDropOnFolder(id, target.id);
    },
    onCancel: clearDrag,
  });

  function noteDragProps(note: NoteItem) {
    const holdProps = holdPropsFor(note.id);
    return {
      ...holdProps,
      draggable: true,
      onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
        if ((event.target as Element).closest("[data-note-select]")) holdProps.onPointerDown(event);
      },
      onDragStart: (event: React.DragEvent) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", note.id);
        setDraggingId(note.id);
      },
      onDragOver: (event: React.DragEvent) => {
        if (!reorderEnabled || reordering || !draggingId || isTempNote(note.id)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setDropFolderKey(null);
        setDropTargetId(draggingId === note.id ? null : note.id);
      },
      onDragLeave: () => setDropTargetId((current) => (current === note.id ? null : current)),
      onDrop: (event: React.DragEvent) => {
        if (!reorderEnabled || reordering || !draggingId || isTempNote(note.id)) return;
        event.preventDefault();
        event.stopPropagation();
        clearDrag();
        onDropOnNote(draggingId, note.id);
      },
      onDragEnd: clearDrag,
    };
  }

  function folderDropProps(key: string, folderId: string | null) {
    return {
      "data-drop-folder": key,
      onDragOver: (event: React.DragEvent) => {
        if (!draggingId) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setDropTargetId(null);
        setDropFolderKey(key);
      },
      onDragLeave: () => setDropFolderKey((current) => current === key ? null : current),
      onDrop: (event: React.DragEvent) => {
        if (!draggingId) return;
        event.preventDefault();
        clearDrag();
        onDropOnFolder(draggingId, folderId);
      },
    };
  }

  function dropEdge(noteId: string) {
    if (!draggingId || dropTargetId !== noteId || !reorderEnabled || reordering) return null;
    return dropEdgeFor(notes, draggingId, noteId);
  }

  function openCollapsedSearch() {
    if (!onToggleCollapsed) return;
    onToggleCollapsed();
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    });
  }

  async function submitFolderEdit() {
    if (!folderEdit || folderEditSaving) return;
    setFolderEditSaving(true);
    setFolderEditError(null);
    const edit = folderEdit;
    const editError = edit.mode === "create"
      ? await onCreateFolder(edit.value)
      : await onRenameFolder(edit.id, edit.value);
    setFolderEditSaving(false);
    if (editError) {
      setFolderEditError(editError);
      return;
    }
    setFolderEdit(null);
  }

  function startFolderCreate() {
    if (collapsed && onToggleCollapsed) onToggleCollapsed();
    setFolderEditError(null);
    setFolderEdit({ mode: "create", value: "" });
  }

  const selectedFolder = folders.find((folder) => folder.id === selectedFolderId);
  const notesHeading = filtering ? "Search results"
    : selectedFolderId === undefined ? "All notes"
    : selectedFolderId === null ? "Unsorted notes"
    : selectedFolder?.name ?? "Notes";

  function sectionHeading(label: string, action?: React.ReactNode) {
    if (collapsed) return <div className="mx-auto my-2 h-px w-8 bg-border" aria-hidden="true" />;
    return (
      <div className="flex h-8 items-center justify-between gap-2 pl-3 pr-1">
        <h2 className="truncate text-xs font-semibold text-muted-foreground">{label}</h2>
        {action}
      </div>
    );
  }

  const rowClass = (active: boolean) => cn(
    "group/row flex min-h-10 items-center rounded-lg transition-colors",
    active ? "bg-accent text-accent-foreground" : "hover:bg-(--ghost-hover)",
  );
  // A selected folder is the context; the selected note keeps the accent.
  const folderRowClass = (active: boolean) => cn(
    "group/row flex min-h-10 items-center rounded-lg transition-colors",
    active ? "bg-muted font-semibold text-foreground" : "hover:bg-(--ghost-hover)",
  );

  function folderRow({ key, label, count, folderId, icon: Icon, acceptsDrop, folder }: {
    key: string;
    label: string;
    count: number;
    folderId: string | null | undefined;
    icon: typeof Folder;
    acceptsDrop: boolean;
    folder?: FolderItem;
  }) {
    const active = !filtering && selectedFolderId === folderId;
    if (folder && folderEdit?.mode === "rename" && folderEdit.id === folder.id && !collapsed) {
      return (
        <form key={key} className="rounded-lg bg-muted/60 p-1.5" onSubmit={(event) => { event.preventDefault(); void submitFolderEdit(); }}>
          <div className="flex items-center gap-1">
            <Input
              ref={folderInputRef}
              value={folderEdit.value}
              maxLength={80}
              onChange={(event) => setFolderEdit({ ...folderEdit, value: event.target.value })}
              onKeyDown={(event) => { if (event.key === "Escape") { setFolderEdit(null); setFolderEditError(null); } }}
              className="h-9 min-w-0 flex-1"
              aria-label="Folder name"
              disabled={folderEditSaving}
            />
            <Button size="icon-touch" variant="ghost" type="submit" aria-label="Save folder name" disabled={folderEditSaving}><Check className="size-4" /></Button>
            <Button size="icon-touch" variant="ghost" type="button" aria-label="Cancel rename" onClick={() => { setFolderEdit(null); setFolderEditError(null); }}><X className="size-4" /></Button>
          </div>
          {folderEditError && <p className="mt-1.5 px-1 text-xs text-destructive" role="alert">{folderEditError}</p>}
        </form>
      );
    }

    if (collapsed) {
      return (
        <div key={key} {...(acceptsDrop ? folderDropProps(key, folderId ?? null) : {})} className={cn("rounded-lg", dropFolderKey === key && "ring-2 ring-ring")}>
          <Button
            type="button" variant="ghost" size="icon-touch"
            className={cn(active && "bg-muted text-foreground hover:bg-muted")}
            onClick={() => selectFolder(folderId)}
            aria-current={active ? "true" : undefined}
            aria-label={label}
            title={label}
          >
            <Icon className="size-4.5" />
          </Button>
        </div>
      );
    }

    return (
      <div
        key={key}
        {...(acceptsDrop ? folderDropProps(key, folderId ?? null) : {})}
        className={cn(folderRowClass(active), dropFolderKey === key && "ring-2 ring-inset ring-ring")}
      >
        <button
          type="button"
          className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg pl-2 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={() => selectFolder(folderId)}
          aria-current={active ? "true" : undefined}
          aria-expanded={folderId === undefined || filtering ? undefined : folderExpanded(folderId)}
          aria-controls={folderId === undefined ? undefined : `${contentsId}-${folderId ?? "unfiled"}`}
        >
          {folderId === undefined
            ? <span className="size-3.5 shrink-0" aria-hidden="true" />
            : <ChevronRight aria-hidden="true" className={cn("size-3.5 shrink-0 text-muted-foreground motion-safe:transition-transform motion-safe:duration-200", folderExpanded(folderId) && "rotate-90", active && "text-foreground")} />}
          <Icon className={cn("size-4 shrink-0", !active && "text-muted-foreground")} aria-hidden />
          <span className="min-w-0 flex-1 truncate">{label}</span>
        </button>
        <span className={cn("flex w-8 shrink-0 justify-end pr-3 text-xs tabular-nums text-muted-foreground", folder && "group-hover/row:hidden group-focus-within/row:hidden pointer-coarse:hidden")}>
          {active && loading && folderId !== undefined
            ? <span className="openoak-delayed-status size-3 animate-spin rounded-full border border-current border-t-transparent" role="status" aria-label="Loading notes" />
            : count}
        </span>
        {folder && (
          <div className="hidden pr-0.5 group-hover/row:block group-focus-within/row:block pointer-coarse:block">
            <ActionsMenu
              label={`${folder.name} options`}
              trigger={
                <Button type="button" size="icon-sm" variant="ghost" className="hover:bg-transparent hover:text-current" aria-label={`${folder.name} options`}>
                  <MoreHorizontal className="size-4" />
                </Button>
              }
              groups={[{ id: "folder", items: [
                { label: "Rename", icon: <Pencil />, onSelect: () => {
                  setFolderEditError(null);
                  window.setTimeout(() => setFolderEdit({ mode: "rename", id: folder.id, value: folder.name }), 0);
                } },
                { label: "Delete folder", icon: <Trash2 />, destructive: true, onSelect: () => onDeleteFolderRequest(folder) },
              ] }]}
            />
          </div>
        )}
      </div>
    );
  }

  function selectButtonKeyDown(event: React.KeyboardEvent, note: NoteItem) {
    if (reorderEnabled && !isTempNote(note.id)) keyboardReorder.onKeyDown(event, note.id);
  }

  /** A snapshot list renders rows only, without the loading and empty states. */
  function renderNotes(nested = false, snapshot?: NoteItem[]) {
    const list = snapshot ?? visibleNotes;
    if (!snapshot && loading) {
      return <div className={cn(!nested && "min-h-16")} aria-busy="true"><p className="openoak-delayed-status px-3 py-2 text-xs text-muted-foreground" role="status">Loading notes…</p></div>;
    }
    if (!snapshot && list.length === 0) {
      return (
        <div className={cn(collapsed ? "sr-only" : nested ? "px-3 py-2 text-xs text-muted-foreground" : "px-3 py-4 text-sm text-muted-foreground")}>
          {filtering ? <><p>No notes match &quot;{query.trim()}&quot;.</p><Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => onQueryChange("")}>Clear search</Button></> : <p>No notes here yet.</p>}
        </div>
      );
    }
    return (
      <>
        <div className={cn(collapsed ? "flex flex-col items-center gap-1" : nested ? "notes-folder-list" : "space-y-0.5")} role="list" aria-label="Notes">
          {list.map((note, index) => {
            const active = note.id === selectedId;
            const canMoveUp = index > 0 || hasPrevious;
            const canMoveDown = index < list.length - 1 || hasNext;
            const snippet = filtering ? note.snippet : undefined;
            const text = snippet?.text || noteExcerpt(note);
            const match = snippet?.match;
            const excerpt = match ? (
              <>{text.slice(0, match.start)}<mark className="rounded-sm bg-amber-300 text-black">{text.slice(match.start, match.end)}</mark>{text.slice(match.end)}</>
            ) : text;
            return (
              <article
                key={note.id}
                role="listitem"
                {...(!isTempNote(note.id) && noteDragProps(note))}
                data-drop-note={note.id}
                data-dragging={draggingId === note.id || undefined}
                data-drop-edge={dropEdge(note.id) ?? undefined}
                className={cn("group/note openoak-drag-item openoak-drop-anchor", nested ? "notes-folder-child" : "rounded-lg")}
              >
                {nested && <span className="notes-folder-connector" aria-hidden="true">
                  <svg viewBox="0 0 16 8" fill="none" focusable="false">
                    <path d="M0.5 0 V2 A6 6 0 0 0 6.5 8 H16" stroke="currentColor" strokeWidth="1" />
                  </svg>
                </span>}
                {collapsed ? (
                  <Button type="button" variant="ghost" size="icon-touch" onClick={() => onSelect(note.id)} data-note-select onKeyDown={(event) => selectButtonKeyDown(event, note)} className={cn(active && "bg-accent text-accent-foreground hover:bg-accent hover:text-accent-foreground")} aria-label={displayTitle(note)} aria-current={active ? "true" : undefined} title={displayTitle(note)}><FileText className="size-4.5" /></Button>
                ) : (
                  <div className={cn(rowClass(active), "items-stretch")}>
                    <button
                      type="button"
                      onClick={() => onSelect(note.id)}
                      data-note-select
                      onKeyDown={(event) => selectButtonKeyDown(event, note)}
                      aria-current={active ? "true" : undefined}
                      className="min-w-0 flex-1 rounded-lg px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <span className="block truncate text-sm font-medium">{displayTitle(note)}</span>
                      <span className={cn("mt-0.5 block text-xs leading-5", filtering ? "line-clamp-2 break-words" : "truncate", active ? "text-current/75" : "text-muted-foreground")}>
                        {filtering && note.folderName ? `${note.folderName} · ` : null}{excerpt}
                      </span>
                    </button>
                    {reorderEnabled && !isTempNote(note.id) && (
                      <div className="hidden shrink-0 flex-col justify-center pr-0.5 group-hover/note:flex group-focus-within/note:flex">
                        <Button type="button" size="icon-xs" variant="ghost" className="aria-disabled:opacity-40 hover:bg-transparent hover:text-current" aria-label={`Move up: ${displayTitle(note)}`} title="Move up" aria-disabled={reordering || !canMoveUp} onClick={() => canMoveUp && moveByStep(note.id, -1)}><ChevronUp /></Button>
                        <Button type="button" size="icon-xs" variant="ghost" className="aria-disabled:opacity-40 hover:bg-transparent hover:text-current" aria-label={`Move down: ${displayTitle(note)}`} title="Move down" aria-disabled={reordering || !canMoveDown} onClick={() => canMoveDown && moveByStep(note.id, 1)}><ChevronDown /></Button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
        {!collapsed && !snapshot && (hasPrevious || hasNext || totalCount > visibleNotes.length) && (
          <div className="mt-2 flex items-center justify-between gap-2 px-1">
            <Button type="button" size="icon-touch" variant="ghost" onClick={onPreviousPage} disabled={!hasPrevious || loading} aria-label="Previous notes page"><ChevronLeft className="size-4" /></Button>
            <span className="text-center text-xs text-muted-foreground">Page {pageIndex + 1} · {visibleNotes.length} of {totalCount}</span>
            <Button type="button" size="icon-touch" variant="ghost" onClick={onNextPage} disabled={!hasNext || loading} aria-label="Next notes page"><ChevronRight className="size-4" /></Button>
          </div>
        )}
      </>
    );
  }

  return (
    <div ref={sidebarRef} className={cn("flex min-h-0 w-full flex-col overflow-hidden", glass ? "app-panel-glass" : "app-panel-solid")}>
      <div className="sr-only" {...reorderLiveRegionProps}>
        <span key={keyboardReorder.announcement.revision}>{keyboardReorder.announcement.text}</span>
      </div>

      <div className={cn("flex h-14 shrink-0 items-center gap-2 px-3", collapsed && "justify-center px-0")}>
        {!collapsed && <h1 className="min-w-0 flex-1 truncate pl-2 text-base font-semibold">OpenOutline</h1>}
        {onToggleCollapsed && (
          <Button type="button" variant="ghost" size="icon-touch" className="hidden text-muted-foreground md:inline-flex" onClick={onToggleCollapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {collapsed ? <PanelLeftOpen className="size-4.5" /> : <PanelLeftClose className="size-4.5" />}
          </Button>
        )}
      </div>

      <div className={cn("space-y-2 px-3 pb-3", collapsed && "flex flex-col items-center space-y-1 px-0")}>
        {collapsed ? (
          <Button type="button" size="icon-touch" variant="ghost" onClick={openCollapsedSearch} aria-label="Search notes" title="Search notes"><Search className="size-4.5" /></Button>
        ) : (
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" aria-hidden />
            <label className="sr-only" htmlFor={searchInputId}>Search notes</label>
            <Input ref={searchInputRef} id={searchInputId} type="search" value={query} onChange={(event) => onQueryChange(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape" && query) { event.preventDefault(); event.stopPropagation(); onQueryChange(""); } }} placeholder="Search notes" className={cn("h-10 min-w-0 flex-1 bg-transparent pl-9 [&::-webkit-search-cancel-button]:hidden", filtering && "pr-10")} />
            {filtering && <Button type="button" size="icon-touch" variant="ghost" className="absolute right-0" onClick={() => onQueryChange("")} aria-label="Clear search" title="Clear search"><X className="size-4" /></Button>}
          </div>
        )}
        <Button
          type="button"
          variant="outline"
          size={collapsed ? "icon-touch" : "form"}
          className={cn(!collapsed && "h-10 w-full gap-2")}
          onClick={onCreate}
          aria-label="New note"
          title={collapsed ? "New note" : undefined}
        >
          <Plus className="size-4.5" />
          {!collapsed && <span>New note</span>}
        </Button>
        {!collapsed && filtering && <p className="px-1 text-xs text-muted-foreground" role="status" aria-live="polite">{totalCount} {totalCount === 1 ? "match" : "matches"} across all notes</p>}
        {error && <p className={cn("px-1 text-xs text-destructive", collapsed && "sr-only")} role="alert">{error}</p>}
      </div>

      <div className={cn("app-scroll-region min-h-0 flex-1 overflow-y-auto px-3 pb-3", collapsed && "px-0")}>
        {!filtering && (
          <section aria-label="Folders">
            {sectionHeading("Folders", (
              <Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={startFolderCreate} aria-label="New folder" title="New folder">
                <FolderPlus className="size-4" />
              </Button>
            ))}
            {collapsed && (
              <div className="flex justify-center">
                <Button type="button" variant="ghost" size="icon-touch" onClick={startFolderCreate} aria-label="New folder" title="New folder"><FolderPlus className="size-4.5" /></Button>
              </div>
            )}
            {!collapsed && folderEdit?.mode === "create" && (
              <form className="mb-1 rounded-lg bg-muted/60 p-1.5" onSubmit={(event) => { event.preventDefault(); void submitFolderEdit(); }}>
                <div className="flex items-center gap-1">
                  <Input ref={folderInputRef} value={folderEdit.value} maxLength={80} onChange={(event) => setFolderEdit({ mode: "create", value: event.target.value })} onKeyDown={(event) => { if (event.key === "Escape") { setFolderEdit(null); setFolderEditError(null); } }} placeholder="Folder name" className="h-9 min-w-0 flex-1" aria-label="New folder name" disabled={folderEditSaving} />
                  <Button size="icon-touch" variant="ghost" type="submit" aria-label="Create folder" disabled={folderEditSaving}><Check className="size-4" /></Button>
                  <Button size="icon-touch" variant="ghost" type="button" aria-label="Cancel new folder" onClick={() => { setFolderEdit(null); setFolderEditError(null); }}><X className="size-4" /></Button>
                </div>
                {folderEditError && <p className="mt-1.5 px-1 text-xs text-destructive" role="alert">{folderEditError}</p>}
              </form>
            )}
            <div className={cn(collapsed ? "flex flex-col items-center gap-1" : "space-y-0.5")}>
              {folderRow({ key: "all", label: "All notes", count: allNotesCount, folderId: undefined, icon: FileText, acceptsDrop: false })}
              {unfiledCount > 0 && <div>{folderRow({ key: "unfiled", label: "Unsorted notes", count: unfiledCount, folderId: null, icon: Files, acceptsDrop: true })}{folderContents(null, "Unsorted notes")}</div>}
              {folders.map((folder) => <div key={folder.id}>{folderRow({ key: folder.id, label: folder.name, count: folder.noteCount, folderId: folder.id, icon: folderExpanded(folder.id) ? FolderOpen : Folder, acceptsDrop: true, folder })}{folderContents(folder.id, folder.name)}</div>)}
            </div>
          </section>
        )}

        {(filtering || selectedFolderId === undefined || collapsed) && (
          <section aria-label={notesHeading} className={cn(!filtering && "mt-4")}>
            {sectionHeading(notesHeading)}
            {renderNotes()}
          </section>
        )}
      </div>

      <div className={cn("shrink-0 border-t border-border/50 p-2", collapsed && "flex justify-center")}>
        <Button type="button" variant="ghost" size={collapsed ? "icon-touch" : "form"} className={cn(!collapsed && "h-10 w-full justify-start gap-3 px-3")} onClick={onOpenSettings} aria-label="Settings" title={collapsed ? "Settings" : undefined}>
          <Settings className="size-4.5" />
          {!collapsed && <span>Settings</span>}
        </Button>
      </div>
    </div>
  );
}
