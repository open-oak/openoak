"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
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
  onOpenNote,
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
  onOpenToday,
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
  onOpenNote: (trigger: HTMLElement) => void;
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
  onOpenToday: () => void;
  onToggleCollapsed?: () => void;
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [dropFolderKey, setDropFolderKey] = useState<string | null>(null);
  const [folderEdit, setFolderEdit] = useState<FolderEdit | null>(null);
  const [folderEditError, setFolderEditError] = useState<string | null>(null);
  const [folderEditSaving, setFolderEditSaving] = useState(false);
  const [closedFolder, setClosedFolder] = useState<{ id: string | null; noteId: string | null } | null>(null);
  const [showLoading, setShowLoading] = useState(false);
  const contentsId = useId();
  const searchInputId = useId();
  const sidebarRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const filtering = query.trim().length > 0;
  const visibleNotes = filtering || selectedFolderId === undefined
    ? notes
    : notes.filter((note) => note.folderId === selectedFolderId);

  useEffect(() => {
    if (!loading) return;
    const timer = window.setTimeout(() => setShowLoading(true), 250);
    return () => {
      window.clearTimeout(timer);
      setShowLoading(false);
    };
  }, [loading]);

  function folderExpanded(folderId: string | null) {
    return !collapsed && !filtering && selectedFolderId === folderId && !(closedFolder?.id === folderId && closedFolder.noteId === selectedId);
  }

  function selectFolder(folderId: string | null | undefined) {
    if (folderId !== undefined && selectedFolderId === folderId && !filtering && !collapsed) {
      setClosedFolder(folderExpanded(folderId) ? { id: folderId, noteId: selectedId } : null);
      return;
    }
    setClosedFolder(null);
    onSelectFolder(folderId);
  }

  function folderContents(folderId: string | null, name: string) {
    return (
      <div id={`${contentsId}-${folderId ?? "unfiled"}`} role="region" aria-label={`Notes in ${name}`}
        hidden={!folderExpanded(folderId)} className="ml-5 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-(--duration-fast)">
        {folderExpanded(folderId) && renderNotes(true)}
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

  function sectionLabel(label: string) {
    return (
      <div className="mb-2 flex h-8 items-center px-2">
        {collapsed ? (
          <div className="h-[3px] w-full rounded-full bg-foreground/35" aria-hidden="true" />
        ) : (
          <span className="text-[11px] font-bold uppercase tracking-[0.15em] text-foreground/60 dark:text-foreground/70">{label}</span>
        )}
      </div>
    );
  }

  function builtInFolderRow({ label, count, folderId, icon: Icon, acceptsDrop }: {
    label: string;
    count: number;
    folderId: string | null | undefined;
    icon: typeof Folder;
    acceptsDrop: boolean;
  }) {
    const active = selectedFolderId === folderId;
    const key = folderId === undefined ? "all" : "unfiled";
    const dropProps = acceptsDrop ? folderDropProps(key, null) : {};
    return (
      <div
        key={key}
        {...dropProps}
        className={cn(
          "rounded-2xl transition",
          dropFolderKey === key && "bg-accent/20 ring-2 ring-inset ring-ring",
        )}
      >
        <Button
          type="button"
          variant="ghost"
          size={collapsed ? "icon-touch" : "form"}
          className={cn(
            !collapsed && "w-full justify-start gap-3 px-3 text-left font-semibold",
            active && "bg-accent text-accent-foreground hover:bg-accent hover:text-accent-foreground ring-1 ring-border/70",
          )}
          onClick={() => selectFolder(folderId)}
          aria-current={active ? "true" : undefined}
          aria-expanded={folderId === undefined || collapsed || filtering ? undefined : folderExpanded(folderId)}
          aria-controls={folderId === undefined ? undefined : `${contentsId}-unfiled`}
          aria-label={label}
          title={collapsed ? label : undefined}
        >
          {!collapsed && folderId !== undefined && <FolderChevron expanded={folderExpanded(folderId)} />}
          <Icon className="size-4.5 shrink-0" />
          {!collapsed && <><span className="min-w-0 flex-1 truncate">{label}</span><span className={cn("text-xs tabular-nums", active ? "text-current/75" : "text-muted-foreground")}>{count}</span></>}
        </Button>
        {folderId !== undefined && folderContents(folderId, label)}
      </div>
    );
  }

  function customFolderRow(folder: FolderItem) {
    const active = selectedFolderId === folder.id;
    const editing = folderEdit?.mode === "rename" && folderEdit.id === folder.id;
    if (editing && !collapsed) {
      return (
        <form key={folder.id} className="rounded-2xl bg-muted/60 p-2 ring-1 ring-border/70" onSubmit={(event) => { event.preventDefault(); void submitFolderEdit(); }}>
          <div className="flex items-center gap-1.5">
            <Folder className="ml-1 size-4 shrink-0 text-muted-foreground" />
            <Input
              ref={folderInputRef}
              value={folderEdit.value}
              maxLength={80}
              onChange={(event) => setFolderEdit({ ...folderEdit, value: event.target.value })}
              onKeyDown={(event) => { if (event.key === "Escape") { setFolderEdit(null); setFolderEditError(null); } }}
              className="h-11 min-w-0 flex-1"
              aria-label="Folder name"
              disabled={folderEditSaving}
            />
            <Button size="icon-touch" variant="ghost" type="submit" aria-label="Save folder name" disabled={folderEditSaving}><Check className="size-3.5" /></Button>
            <Button size="icon-touch" variant="ghost" type="button" aria-label="Cancel rename" onClick={() => { setFolderEdit(null); setFolderEditError(null); }}><X className="size-3.5" /></Button>
          </div>
          {folderEditError && <p className="mt-1.5 px-1 text-xs text-red-700 dark:text-red-200" role="alert">{folderEditError}</p>}
        </form>
      );
    }

    return (
      <div
        key={folder.id}
        {...folderDropProps(folder.id, folder.id)}
        className={cn(
          "flex items-center rounded-2xl transition",
          collapsed && "justify-center",
          !active && "hover:bg-muted/70",
          dropFolderKey === folder.id && "bg-accent/20 ring-2 ring-inset ring-ring",
          active && !collapsed && "bg-accent text-accent-foreground ring-1 ring-border/70",
        )}
      >
        <Button
          type="button"
          variant="ghost"
          size={collapsed ? "icon-touch" : "form"}
          className={cn(
            !collapsed && "min-w-0 flex-1 justify-start gap-3 pl-3 pr-1 text-left font-semibold hover:bg-transparent hover:text-current",
            active && collapsed && "bg-accent text-accent-foreground ring-1 ring-border/70",
          )}
          onClick={() => selectFolder(folder.id)}
          aria-current={active ? "true" : undefined}
          aria-expanded={collapsed || filtering ? undefined : folderExpanded(folder.id)}
          aria-controls={`${contentsId}-${folder.id}`}
          aria-label={folder.name}
          title={collapsed ? folder.name : undefined}
        >
          {!collapsed && <FolderChevron expanded={folderExpanded(folder.id)} />}
          {active ? <FolderOpen className="size-4.5 shrink-0" /> : <Folder className="size-4.5 shrink-0" />}
          {!collapsed && <span className="min-w-0 flex-1 truncate">{folder.name}</span>}
        </Button>
        {!collapsed && (
          <ActionsMenu
            label={`${folder.name} options`}
            trigger={
              <Button type="button" size="icon-touch" variant="ghost" aria-label={`${folder.name} options`}>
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
        )}
        {!collapsed && <span className={cn("w-8 shrink-0 pr-3 text-right text-xs tabular-nums", active ? "text-current/75" : "text-muted-foreground")}>{folder.noteCount}</span>}
      </div>
    );
  }

  function renderNotes(nested = false) {
    return (
        <div className={nested ? "pb-1" : "py-1"}>
          {loading ? <div className="min-h-[72px]" aria-busy="true">{showLoading && <p className="px-3 py-2 text-xs text-muted-foreground" role="status">Loading notes…</p>}</div> : visibleNotes.length === 0 ? (
            <div className={cn(collapsed ? "sr-only" : "m-2 rounded-2xl border border-dashed border-border p-5 text-center text-sm text-muted-foreground")}>
              {filtering ? <><p>No notes match &quot;{query.trim()}&quot;.</p><Button type="button" size="form" variant="outline" className="mt-3" onClick={() => onQueryChange("")}>Clear search</Button></> : <p>No notes here yet.</p>}
            </div>
          ) : (
            <div className={cn(collapsed ? "flex flex-col items-center gap-1" : nested ? "notes-folder-list" : "space-y-1")} role="list" aria-label="Notes">
              {visibleNotes.map((note, index) => {
                const active = note.id === selectedId;
                const canMoveUp = index > 0 || hasPrevious;
                const canMoveDown = index < visibleNotes.length - 1 || hasNext;
                const edge = dropEdge(note.id);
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
                    data-drop-edge={edge ?? undefined}
                    className={cn("group/note openoak-drag-item openoak-drop-anchor", nested ? "notes-folder-child" : "rounded-2xl")}
                  >
                    {nested && <span className="notes-folder-connector" aria-hidden="true">
                      <svg viewBox="0 0 16 8" fill="none" focusable="false">
                        <path d="M0.5 0 V2 A6 6 0 0 0 6.5 8 H16" stroke="currentColor" strokeWidth="1" />
                      </svg>
                    </span>}
                    {collapsed ? (
                      <Button type="button" variant="ghost" onClick={() => onSelect(note.id)} data-note-select onKeyDown={(event) => { if (reorderEnabled && !isTempNote(note.id)) keyboardReorder.onKeyDown(event, note.id); }} size="icon-touch" className={cn(active && "bg-accent text-accent-foreground hover:bg-accent hover:text-accent-foreground")} aria-label={displayTitle(note)} aria-current={active ? "true" : undefined} title={displayTitle(note)}><FileText className="size-4.5" /></Button>
                    ) : (
                      <div className={cn("flex w-full items-stretch gap-1 rounded-2xl transition", nested && "ring-1 ring-inset ring-border/70", active ? "bg-accent text-accent-foreground ring-1 ring-border/70" : "hover:bg-muted/70")}>
                        <Button type="button" variant="ghost" onClick={() => onSelect(note.id)} data-note-select onKeyDown={(event) => { if (reorderEnabled && !isTempNote(note.id)) keyboardReorder.onKeyDown(event, note.id); }} aria-current={active ? "true" : undefined} className="h-auto min-w-0 flex-1 items-start justify-start overflow-hidden rounded-2xl px-3 py-3 text-left hover:bg-transparent hover:text-current">
                          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{displayTitle(note)}</span><span className={cn("mt-1 block text-xs leading-5", filtering ? "line-clamp-2 break-words" : "truncate", active ? "text-current/76" : "text-muted-foreground")}>{filtering && note.folderName ? `${note.folderName} · ` : null}{excerpt}</span></span>
                        </Button>
                        {reorderEnabled && !isTempNote(note.id) && (
                          <div className="pointer-events-none absolute right-0 flex shrink-0 flex-col justify-center pr-1 opacity-0 group-hover/note:pointer-events-auto group-hover/note:static group-hover/note:opacity-100 group-focus-within/note:pointer-events-auto group-focus-within/note:static group-focus-within/note:opacity-100">
                            <Button type="button" size="sm" variant="ghost" className="aria-disabled:opacity-50 max-md:h-11 hover:text-current" aria-label={`Move up: ${displayTitle(note)}`} aria-disabled={reordering || !canMoveUp} onClick={() => canMoveUp && moveByStep(note.id, -1)}>Move up</Button>
                            <Button type="button" size="sm" variant="ghost" className="aria-disabled:opacity-50 max-md:h-11 hover:text-current" aria-label={`Move down: ${displayTitle(note)}`} aria-disabled={reordering || !canMoveDown} onClick={() => canMoveDown && moveByStep(note.id, 1)}>Move down</Button>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {!collapsed && (hasPrevious || hasNext || totalCount > visibleNotes.length) && (
            <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/60 px-2 pt-3">
              <Button type="button" size="icon-touch" variant="ghost" onClick={onPreviousPage} disabled={!hasPrevious || loading} aria-label="Previous notes page"><ChevronLeft className="size-3.5" /></Button>
              <span className="text-center text-[11px] text-muted-foreground">Page {pageIndex + 1} · {visibleNotes.length} of {totalCount}</span>
              <Button type="button" size="icon-touch" variant="ghost" onClick={onNextPage} disabled={!hasNext || loading} aria-label="Next notes page"><ChevronRight className="size-3.5" /></Button>
            </div>
          )}
        </div>
    );
  }

  return (
    <div ref={sidebarRef} className={cn("flex min-h-0 w-full flex-col overflow-hidden", glass ? "app-panel-glass" : "app-panel-solid")}>
      <div className="sr-only" {...reorderLiveRegionProps}>
        <span key={keyboardReorder.announcement.revision}>{keyboardReorder.announcement.text}</span>
      </div>
      <div className="relative flex min-h-[54px] w-full shrink-0 items-start justify-center px-4 pt-4 pb-2">
        {collapsed ? <span className="flex size-[30px] items-center justify-center text-xl leading-none" aria-hidden="true">📝</span> : <h1 className="flex h-[30px] items-center whitespace-nowrap text-[19px] font-bold text-foreground max-md:text-[22px]">OpenOutline</h1>}
      </div>

      <div className="app-scroll-region min-h-0 flex-1 overflow-y-auto px-2">
        <div className="p-2 pb-3">
          {collapsed ? (
            <div className="flex justify-center">
              <Button type="button" size="icon-touch" variant="ghost" onClick={openCollapsedSearch} aria-label="Search notes" title="Search notes"><Search className="size-4.5" /></Button>
            </div>
          ) : (
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-3 size-4 text-muted-foreground" aria-hidden />
              <label className="sr-only" htmlFor={searchInputId}>Search notes</label>
              <Input ref={searchInputRef} id={searchInputId} type="search" value={query} onChange={(event) => onQueryChange(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape" && query) { event.preventDefault(); event.stopPropagation(); onQueryChange(""); } }} placeholder="Search notes" className={cn("h-11 min-w-0 flex-1 bg-transparent pl-9 [&::-webkit-search-cancel-button]:hidden", filtering && "pr-11")} />
              {filtering && <Button type="button" size="icon-touch" variant="ghost" className="absolute right-0 size-11" onClick={() => onQueryChange("")} aria-label="Clear search" title="Clear search"><X className="size-3.5" /></Button>}
            </div>
          )}
          <Button
            type="button"
            variant="ghost"
            size={collapsed ? "icon-touch" : "form"}
            className={cn("mt-2", collapsed ? "mx-auto" : "w-full justify-start gap-3")}
            onClick={onOpenToday}
            aria-label="Today"
            title={collapsed ? "Today" : undefined}
          >
            <CalendarDays className="size-4.5" aria-hidden="true" />
            {!collapsed && <span>Today</span>}
          </Button>
          <Button
            type="button"
            variant="outline"
            size={collapsed ? "icon-touch" : "form"}
            onClick={(event) => onOpenNote(event.currentTarget)}
            className={cn("mt-2", collapsed ? "mx-auto" : "w-full")}
            aria-label="Open note"
            aria-keyshortcuts="Control+P Meta+P"
            title={collapsed ? "Open note" : undefined}
          >
            {collapsed ? <FileText className="size-4.5" aria-hidden /> : "Open note"}
          </Button>
          <div className={cn("mt-3", collapsed ? "flex flex-col items-center gap-2" : "flex gap-2")}>
            <Button
              type="button"
              variant="default"
              size={collapsed ? "icon-touch" : "form"}
              className={cn(collapsed ? "mx-auto" : "min-w-0 flex-1 gap-2")}
              onClick={onCreate}
              aria-label="New note"
              title={collapsed ? "New note" : undefined}
            >
              <Plus className="size-4.5" />
              {!collapsed && <span>New note</span>}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon-touch"
              className="size-11"
              onClick={startFolderCreate}
              aria-label="New folder"
              title="New folder"
            >
              <FolderPlus className="size-4.5" />
            </Button>
          </div>
          {!collapsed && folderEdit?.mode === "create" && (
            <form className="mt-2 rounded-2xl bg-muted/60 p-2 ring-1 ring-border" onSubmit={(event) => { event.preventDefault(); void submitFolderEdit(); }}>
              <div className="flex items-center gap-1.5">
                <FolderPlus className="ml-1 size-4 shrink-0 text-muted-foreground" />
                <Input ref={folderInputRef} value={folderEdit.value} maxLength={80} onChange={(event) => setFolderEdit({ mode: "create", value: event.target.value })} onKeyDown={(event) => { if (event.key === "Escape") { setFolderEdit(null); setFolderEditError(null); } }} placeholder="Folder name" className="h-11 min-w-0 flex-1" aria-label="New folder name" disabled={folderEditSaving} />
                <Button size="icon-touch" variant="ghost" type="submit" aria-label="Create folder" disabled={folderEditSaving}><Check className="size-3.5" /></Button>
                <Button size="icon-touch" variant="ghost" type="button" aria-label="Cancel new folder" onClick={() => { setFolderEdit(null); setFolderEditError(null); }}><X className="size-3.5" /></Button>
              </div>
              {folderEditError && <p className="mt-1.5 px-1 text-xs text-red-700 dark:text-red-200" role="alert">{folderEditError}</p>}
            </form>
          )}
          {!collapsed && filtering && <p className="mt-2 text-xs text-muted-foreground" role="status" aria-live="polite">{totalCount} {totalCount === 1 ? "match" : "matches"} across all notes</p>}
          {error && <p className={cn("mt-2 text-xs text-red-700 dark:text-red-200", collapsed && "sr-only")} role="alert">{error}</p>}
        </div>

        <div className="p-2 pt-1">
          {sectionLabel("Folders")}
          <div className={cn(collapsed ? "flex flex-col items-center gap-1" : "space-y-1")}>
            {folders.length > 0 && builtInFolderRow({ label: "All notes", count: allNotesCount, folderId: undefined, icon: FileText, acceptsDrop: false })}
            {unfiledCount > 0 && builtInFolderRow({ label: "Unsorted notes", count: unfiledCount, folderId: null, icon: Files, acceptsDrop: true })}
            {folders.map((folder) => <div key={folder.id}>{customFolderRow(folder)}{folderContents(folder.id, folder.name)}</div>)}
          </div>
        </div>

        {(filtering || selectedFolderId === undefined || collapsed) && (
          <div className="p-2 pt-4">
            {sectionLabel(filtering ? "Search results" : "All notes")}
            {renderNotes()}
          </div>
        )}
      </div>

      <div className={cn("flex shrink-0 flex-col gap-2 px-4 pb-4", collapsed && "items-center")}>
        {onToggleCollapsed && <Button type="button" variant="ghost" size={collapsed ? "icon-touch" : "form"} className="hidden gap-3 md:inline-flex md:justify-start" onClick={onToggleCollapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : "Collapse sidebar"}>{collapsed ? <PanelLeftOpen className="size-4.5" /> : <PanelLeftClose className="size-4.5" />}{!collapsed && <span>Collapse sidebar</span>}</Button>}
        <Button type="button" variant="ghost" size={collapsed ? "icon-touch" : "form"} className={cn(!collapsed && "justify-start gap-3")} onClick={onOpenSettings} aria-label="Settings" title={collapsed ? "Settings" : undefined}><Settings className="size-4.5" />{!collapsed && <span>Settings</span>}</Button>
      </div>
    </div>
  );
}


function FolderChevron({ expanded }: { expanded: boolean }) {
  return (
    <ChevronRight
      aria-hidden="true"
      className={cn("size-3.5 shrink-0 motion-safe:transition-transform motion-safe:duration-200", expanded && "rotate-90")}
    />
  );
}
