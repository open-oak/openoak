"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import {
  createFolder,
  createNote,
  deleteFolder,
  deleteNote,
  getNote,
  openToday,
  loadNotesPage,
  moveNote,
  moveNoteToFolder,
  renameFolder,
  updateNote,
  updateSettings,
} from "@/app/actions";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import {
  dropEdgeFor,
  excerptFromNoteBody,
  isTempNote,
  mergeServerNote,
  sortNotes,
  type SavePatch,
  type SaveState,
} from "@/lib/notes-view";
import { cn } from "@/lib/utils";
import { folderMoveRemainsVisible } from "@/lib/folder-view";
import { folderNameKey } from "@/lib/folder-validation";
import type { NoteMove } from "@/lib/note-order";
import type { FolderItem, NoteItem, NotesPage, NotesSettings } from "@/lib/types";
import { MAX_NOTE_BODY_LENGTH, NOTE_BODY_LIMIT_MESSAGE } from "@/lib/note-validation";
import type { NoteSaveStatus } from "@/lib/note-save-queue";
import { NotesPageCache, notesPageKey } from "@/lib/notes-page-cache";
import { Background } from "./notes/background";
import { AiEditsDialog } from "./notes/ai-edits-dialog";
import { ConfirmDeleteDialog } from "./notes/confirm-delete-dialog";
import { ConfirmDeleteFolderDialog } from "./notes/confirm-delete-folder-dialog";
import { COLOR_MODE_STORAGE_KEY, SIDEBAR_STORAGE_KEY } from "./notes/constants";
import { getWallpaperImage } from "@/lib/appearance-options";
import { AppearancePicker } from "./notes/appearance-picker";
import { DesktopNoteActions } from "./notes/desktop-note-actions";
import { Editor, type NoteDownload } from "./notes/editor";
import { MobileOverlay } from "./notes/mobile-overlay";
import { MobileTopBar } from "./notes/mobile-top-bar";
import { NoteSwitcher, recordRecentNote } from "./notes/note-switcher";
import { NotesSidebar } from "./notes/notes-sidebar";
import { SaveConflictBanner } from "./notes/save-conflict-banner";
import { SettingsMenu } from "./notes/settings-menu";
import { useNoteDrafts } from "./notes/use-note-drafts";
import { useNoteSaving } from "./notes/use-note-saving";

function subscribeToConnection(change: () => void) {
  window.addEventListener("online", change);
  window.addEventListener("offline", change);
  return () => {
    window.removeEventListener("online", change);
    window.removeEventListener("offline", change);
  };
}

export function NotesApp({
  ownerReceipt,
  name,
  email,
  initialNotes,
  initialSelectedNote,
  initialTotalCount,
  initialNextCursor,
  pageSize,
  initialSettings,
  initialFolders,
  initialUnfiledCount,
  accountUrl,
  publicUrl,
  initialSelectedId,
}: {
  ownerReceipt: string;
  name: string | null;
  email: string | null;
  initialNotes: NoteItem[];
  initialSelectedNote: NoteItem | null;
  initialTotalCount: number;
  initialNextCursor: string | null;
  pageSize: number;
  initialSettings: NotesSettings;
  initialFolders: FolderItem[];
  initialUnfiledCount: number;
  accountUrl: string;
  publicUrl: string;
  initialSelectedId?: string;
}) {
  useVisualViewport();
  const foldRef = useRef<(collapse: boolean) => void>(null);
  const copyRef = useRef<() => void>(null);
  const downloadRef = useRef<NoteDownload>(null);
  const downloadNote: NoteDownload = (format) => downloadRef.current?.(format);
  const [, startTransition] = useTransition();
  const [notes, setNotes] = useState(() => sortNotes(initialNotes));
  const [folders, setFolders] = useState(initialFolders);
  const [unfiledCount, setUnfiledCount] = useState(initialUnfiledCount);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null | undefined>(
    initialSelectedNote?.folderId ?? null,
  );
  const [activeNote, setActiveNote] = useState(initialSelectedNote);
  const [checkedDraftId, setCheckedDraftId] = useState<string | null>(null);
  const { drafts: deviceDrafts, unavailable: draftStorageUnavailable } = useNoteDrafts(initialSettings.id, ownerReceipt);
  const offline = useSyncExternalStore(subscribeToConnection, () => !navigator.onLine, () => false);
  const [totalCount, setTotalCount] = useState(initialTotalCount);
  const [allNotesCount, setAllNotesCount] = useState(() => initialUnfiledCount + initialFolders.reduce((count, folder) => count + folder.noteCount, 0));
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageCursors, setPageCursors] = useState<Array<string | undefined>>([undefined]);
  const [listLoading, setListLoading] = useState(false);
  const [pageCache] = useState(() => {
    const cache = new NotesPageCache();
    cache.write(notesPageKey(undefined, "", initialSelectedNote?.folderId ?? null), {
      items: initialNotes, totalCount: initialTotalCount, nextCursor: initialNextCursor,
      folders: initialFolders, unfiledCount: initialUnfiledCount,
      allNotesCount: initialUnfiledCount + initialFolders.reduce((count, folder) => count + folder.noteCount, 0),
    });
    return cache;
  });
  const [noteErrorId, setNoteErrorId] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [settings, setSettings] = useState(initialSettings);
  const [selectedId, setSelectedId] = useState(
    initialSelectedId ?? initialSelectedNote?.id ?? initialNotes[0]?.id ?? null,
  );
  const [query, setQuery] = useState("");
  const [focusMobileSearch, setFocusMobileSearch] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const switcherTriggerRef = useRef<HTMLElement | null>(null);
  const recentStorageKey = `open-outline:recent-notes:${email ?? ""}`;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiEditsNoteId, setAiEditsNoteId] = useState<string | null>(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [appearanceAnchor, setAppearanceAnchor] = useState<{ top: number; right: number } | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [message, setMessage] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NoteItem | null>(null);
  const [folderDeleteTarget, setFolderDeleteTarget] = useState<FolderItem | null>(null);
  const [reordering, setReordering] = useState(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [autoFocusTitleFor, setAutoFocusTitleFor] = useState<string | null>(null);
  const [desktopActionsInside, setDesktopActionsInside] = useState(false);

  const notesRef = useRef(notes);
  const foldersRef = useRef(folders);
  const selectedFolderIdRef = useRef<string | null | undefined>(selectedFolderId);
  const activeNoteRef = useRef(activeNote);
  const pageRequestRef = useRef(0);
  const noteRequestRef = useRef(0);
  const searchReadyRef = useRef(false);
  const settingsSaveVersionRef = useRef(0);
  const sidebarStorageReadyRef = useRef(false);
  const createInFlightRef = useRef(false);
  const reorderInFlightRef = useRef(false);
  const overlayReturnFocusRef = useRef<HTMLElement | null>(null);
  const mainShellRef = useRef<HTMLDivElement>(null);
  const editorPanelRef = useRef<HTMLElement>(null);
  const floatingActionsRef = useRef<HTMLDivElement>(null);
  const draftsRef = useRef(new Map<string, NoteItem>());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const deletingRef = useRef<string | null>(null);
  const [noteSaveStatuses, setNoteSaveStatuses] = useState(() => new Map<string, NoteSaveStatus>());
  const [editorLoad, setEditorLoad] = useState(0);
  const [backlinksRefresh, setBacklinksRefresh] = useState(0);

  useEffect(() => {
    notesRef.current = notes;
  }, [notes]);

  useEffect(() => {
    foldersRef.current = folders;
  }, [folders]);

  useEffect(() => {
    selectedFolderIdRef.current = selectedFolderId;
  }, [selectedFolderId]);

  useEffect(() => {
    activeNoteRef.current = activeNote;
  }, [activeNote]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = settings.colorMode === "dark" || (settings.colorMode === "auto" && media.matches);
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.classList.toggle("light", !dark);
    };
    apply();
    // The pre-paint script in the root layout reads this on the next load.
    try {
      window.localStorage.setItem(COLOR_MODE_STORAGE_KEY, settings.colorMode);
    } catch {
      // Storage can be unavailable; the server setting still applies after hydration.
    }
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [settings.colorMode]);

  useEffect(() => {
    const currentTheme = settings.accentColor !== "default"
      ? settings.accentColor
      : null;
    if (currentTheme) document.documentElement.setAttribute("data-current-theme", currentTheme);
    else document.documentElement.removeAttribute("data-current-theme");
    return () => document.documentElement.removeAttribute("data-current-theme");
  }, [settings.accentColor]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const stored = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
      sidebarStorageReadyRef.current = true;
      setSidebarCollapsed(stored === "true");
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!sidebarStorageReadyRef.current) return;
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  useLayoutEffect(() => {
    const shell = mainShellRef.current;
    const panel = editorPanelRef.current;
    const floating = floatingActionsRef.current;
    if (!panel || !floating) return;

    let frame = 0;
    const measure = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        if (!window.matchMedia("(min-width: 768px)").matches) {
          setDesktopActionsInside(false);
          return;
        }
        const panelRect = panel.getBoundingClientRect();
        const floatingRect = floating.getBoundingClientRect();
        const shouldMoveInside = floatingRect.left < panelRect.right + 8;
        setDesktopActionsInside((current) => current === shouldMoveInside ? current : shouldMoveInside);
      });
    };

    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    observer.observe(floating);
    shell?.addEventListener("transitionend", measure);
    window.addEventListener("resize", measure);
    measure();

    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      shell?.removeEventListener("transitionend", measure);
      window.removeEventListener("resize", measure);
    };
  }, []);

  const selectedFolderIsEmpty = folders.some((folder) => folder.id === selectedFolderId && folder.noteCount === 0);
  const selectedNote = selectedFolderIsEmpty
    ? null
    : activeNote?.id === selectedId && checkedDraftId === selectedId ? activeNote : null;
  const noteLoading = !selectedFolderIsEmpty && Boolean(
    selectedId && !selectedNote && noteErrorId !== selectedId,
  );
  const openNoteId = selectedNote?.id;

  useEffect(() => {
    if (!openNoteId) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("note") === openNoteId) return;
    url.searchParams.set("note", openNoteId);
    window.history.replaceState(null, "", url);
  }, [openNoteId]);

  const wallpaperImage = getWallpaperImage(settings.wallpaper, settings.wallpaperBlur);

  const openSwitcher = useCallback((trigger: EventTarget | null) => {
    switcherTriggerRef.current = trigger instanceof HTMLElement ? trigger : null;
    setSwitcherOpen(true);
  }, []);

  useEffect(() => {
    const id = selectedNote?.id;
    if (id && !id.startsWith("temp-")) recordRecentNote(recentStorageKey, id);
  }, [recentStorageKey, selectedNote?.id]);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey ||
          event.isComposing || event.key.toLowerCase() !== "p") return;
      if (settingsOpen || appearanceOpen || deleteTarget || folderDeleteTarget) return;
      event.preventDefault();
      if (!switcherOpen) openSwitcher(document.activeElement);
    };
    window.addEventListener("keydown", onShortcut, true);
    return () => window.removeEventListener("keydown", onShortcut, true);
  }, [appearanceOpen, deleteTarget, folderDeleteTarget, openSwitcher, settingsOpen, switcherOpen]);

  const rememberOverlayTrigger = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) overlayReturnFocusRef.current = document.activeElement;
  }, []);

  const restoreOverlayTrigger = useCallback(() => {
    requestAnimationFrame(() => {
      const target = overlayReturnFocusRef.current;
      if (target?.isConnected) target.focus();
      else document.querySelector<HTMLElement>('[aria-label="Open OpenOutline navigation"]')?.focus();
    });
  }, []);

  const restoreNoteOptionsFocus = useCallback(() => {
    requestAnimationFrame(() => {
      const buttons = mainShellRef.current?.querySelectorAll<HTMLButtonElement>('[aria-label="Note options"]');
      const visibleButtons = [...(buttons ?? [])].filter((button) =>
        button.getClientRects().length > 0 && getComputedStyle(button).visibility === "visible");
      const previous = overlayReturnFocusRef.current;
      const trigger = visibleButtons.find((button) => button === previous) ?? visibleButtons[0];
      trigger?.focus();
    });
  }, []);

  const handleOpenAppearance = useCallback((anchor: { top: number; right: number } | null) => {
    rememberOverlayTrigger();
    setAppearanceAnchor(anchor);
    setAppearanceOpen(true);
  }, [rememberOverlayTrigger]);

  const setError = useCallback((error: string) => {
    setSaveState("error");
    setMessage(error);
  }, []);

  const fetchNotesPage = useCallback(
    async (
      cursor: string | undefined,
      index: number,
      search: string,
      folderId: string | null | undefined,
      resetHistory = false,
      refreshOrder = false,
    ) => {
      const request = ++pageRequestRef.current;
      const key = notesPageKey(cursor, search, folderId);
      const applyPage = (data: NotesPage) => {
        setNotes((current) => {
          if (!refreshOrder) return data.items;
          // Keep the sidebar metadata for drafts while refreshing their ranks.
          const localById = new Map(current.map((note) => [note.id, note]));
          return data.items.map((note) => {
            const local = localById.get(note.id);
            return local ? { ...local, sortOrder: note.sortOrder } : note;
          });
        });
        if (refreshOrder) {
          setActiveNote((current) => {
            const summary = data.items.find((note) => note.id === current?.id);
            return current && summary ? { ...current, sortOrder: summary.sortOrder } : current;
          });
        }
        setTotalCount(data.totalCount);
        setAllNotesCount(data.allNotesCount);
        setUnfiledCount(data.unfiledCount);
        setFolders(data.folders);
        foldersRef.current = data.folders;
        setNextCursor(data.nextCursor);
        setPageIndex(index);
        setPageCursors((current) => {
          if (resetHistory) return [undefined];
          const next = current.slice(0, index + 1);
          next[index] = cursor;
          return next;
        });
      };
      const cached = pageCache.read(key);
      if (cached) {
        setListLoading(false);
        setPageError(null);
        applyPage(cached);
        return;
      }
      const version = pageCache.version;
      if (!refreshOrder) setListLoading(true);
      setPageError(null);
      let result;
      try {
        result = await loadNotesPage({
          cursor,
          query: search.trim() || undefined,
          folderId,
        });
      } catch (error) {
        console.error("loadNotesPage request failed:", error);
        if (request === pageRequestRef.current) {
          setListLoading(false);
          setPageError("Could not load notes. Check your connection and try again.");
        }
        return;
      }
      if (request !== pageRequestRef.current) return;

      setListLoading(false);
      if (!result.ok) {
        setPageError(result.error);
        return;
      }

      pageCache.write(key, result.data, version);
      applyPage(result.data);
    },
    [pageCache],
  );

  useEffect(() => {
    if (!searchReadyRef.current) {
      searchReadyRef.current = true;
      return;
    }
    const timeout = window.setTimeout(() => {
      void fetchNotesPage(undefined, 0, query, selectedFolderIdRef.current, true);
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [fetchNotesPage, query]);

  const handleSelectNote = useCallback((id: string) => {
    if (id !== selectedId) noteRequestRef.current++;
    setNoteErrorId(null);
    setSaveState("saved");
    setMessage(null);
    setActiveNote((current) => (current?.id === id ? current : null));
    setSelectedId(id);
  }, [selectedId]);

  const showNextPage = useCallback(() => {
    if (!nextCursor || listLoading) return;
    void fetchNotesPage(nextCursor, pageIndex + 1, query, selectedFolderId);
  }, [fetchNotesPage, listLoading, nextCursor, pageIndex, query, selectedFolderId]);

  const showPreviousPage = useCallback(() => {
    if (pageIndex === 0 || listLoading) return;
    const previousIndex = pageIndex - 1;
    void fetchNotesPage(pageCursors[previousIndex], previousIndex, query, selectedFolderId);
  }, [fetchNotesPage, listLoading, pageCursors, pageIndex, query, selectedFolderId]);

  const persistNotePatch = useCallback(async (id: string, patch: SavePatch) => {
    const draft = draftsRef.current.get(id);
    if (!draft) return;
    if (patch.body !== undefined && patch.body.length > MAX_NOTE_BODY_LENGTH) {
      return { ok: false, error: NOTE_BODY_LIMIT_MESSAGE } as const;
    }
    const result = await pageCache.mutate(() => updateNote({ id, baseRevision: draft.revision, ...patch }));
    if (!result.ok) return result;

    const local = draftsRef.current.get(id);
    const merged = local ? mergeServerNote(local, result.data, patch) : result.data;
    draftsRef.current.set(id, merged);
    deviceDrafts.acknowledge(patch, merged);
    if (activeNoteRef.current?.id === id) {
      activeNoteRef.current = mergeServerNote(activeNoteRef.current, result.data, patch);
    }
    setActiveNote((current) => current?.id === id ? mergeServerNote(current, result.data, patch) : current);
    setNotes((current) => current.map((note) => note.id === id
      ? {
          ...mergeServerNote(note, result.data, patch),
          excerpt: merged.excerpt,
        }
      : note));
  }, [deviceDrafts, pageCache]);

  const noteSavingChanged = useCallback((id: string, status: NoteSaveStatus | undefined) => {
    if (!status) draftsRef.current.delete(id);
    setNoteSaveStatuses((current) => {
      const next = new Map(current);
      if (status) next.set(id, status);
      else next.delete(id);
      return next;
    });
  }, []);
  const saveQueue = useNoteSaving(persistNotePatch, noteSavingChanged);

  const selectedSave = selectedId ? noteSaveStatuses.get(selectedId) : undefined;
  const saveFailure = selectedSave?.kind === "failed" ? selectedSave.reason : undefined;
  const noteSaveState = saveFailure ? "error"
    : selectedSave?.kind === "saving" || (deletingId && deletingId === selectedId) ? "saving"
    : saveState;

  const applyLocalNote = useCallback((note: NoteItem) => {
    draftsRef.current.set(note.id, note);
    pageCache.invalidate();
    setSaveState("saved");
    setMessage(null);
    setNotes((current) => current.map((item) => item.id === note.id ? {
      ...item, title: note.title, color: note.color, excerpt: note.excerpt,
    } : item));
  }, [pageCache]);

  const patchNote = useCallback((id: string, patch: SavePatch) => {
    if (deletingRef.current === id) return;
    const active = activeNoteRef.current;
    const local = draftsRef.current.get(id) ?? (active?.id === id ? active : null);
    if (!local) return;
    const next = {
      ...local,
      ...patch,
      ...(patch.body !== undefined ? { excerpt: excerptFromNoteBody(patch.body) } : {}),
    };
    applyLocalNote(next);
    setActiveNote((current) => current?.id === id ? { ...current, ...patch, excerpt: next.excerpt } : current);
    deviceDrafts.queue(next, patch);
    saveQueue.queue(id, patch);
  }, [applyLocalNote, deviceDrafts, saveQueue]);

  useEffect(() => {
    if (!selectedId || (checkedDraftId === selectedId && activeNote?.id === selectedId)) return;
    const request = ++noteRequestRef.current;
    const inMemory = draftsRef.current.get(selectedId);
    if (inMemory) {
      setActiveNote(inMemory);
      setCheckedDraftId(selectedId);
      return;
    }

    let cancelled = false;
    async function openNote(id: string) {
      const current = activeNoteRef.current;
      const [result, draft] = await Promise.all([
        current?.id === id && current.body !== null ? { ok: true, data: current } as const : getNote(id),
        deviceDrafts.read(id),
      ]);
      if (cancelled || request !== noteRequestRef.current) return;
      if (!result.ok) {
        setNoteErrorId(id);
        setPageError(result.error);
        return;
      }
      const server = result.data;
      if (draft) {
        const stale = draft.baseRevision !== server.revision;
        const patch = stale ? { ...draft.patch, title: draft.title, body: draft.body } : draft.patch;
        const body = patch.body ?? server.body ?? "";
        const restored = {
          ...server, ...patch, revision: draft.baseRevision, excerpt: excerptFromNoteBody(body),
        };
        applyLocalNote(restored);
        setActiveNote(restored);
        deviceDrafts.restore(draft);
        if (stale) {
          saveQueue.block(id, draft.patch, {
            ok: false, conflict: true,
            current: { revision: server.revision, title: server.title, body: server.body ?? "", updatedAt: server.updatedAt },
          });
        } else {
          saveQueue.queue(id, draft.patch);
        }
      } else {
        setActiveNote(server);
      }
      setNoteErrorId(null);
      setCheckedDraftId(id);
    }

    void openNote(selectedId).catch((error) => {
      console.error("getNote request failed:", error);
      if (!cancelled && request === noteRequestRef.current) {
        setNoteErrorId(selectedId);
        setPageError("Could not load this note. Check your connection and try again.");
      }
    });
    return () => { cancelled = true; };
  }, [activeNote?.id, applyLocalNote, checkedDraftId, deviceDrafts, offline, saveQueue, selectedId]);

  async function loadLatestNote(id: string) {
    const failure = saveQueue.failure(id)?.reason;
    const draft = draftsRef.current.get(id);
    const request = ++noteRequestRef.current;
    try {
      const result = await getNote(id);
      if (request !== noteRequestRef.current || activeNoteRef.current?.id !== id
        || saveQueue.failure(id)?.reason !== failure || draftsRef.current.get(id) !== draft) return;
      if (!result.ok) {
        setMessage(result.error);
        return;
      }
      deviceDrafts.discard(id);
      saveQueue.cancel(id);
      pageCache.invalidate();
      setActiveNote(result.data);
      setEditorLoad((version) => version + 1);
      setSaveState("saved");
      setMessage(null);
      void fetchNotesPage(pageCursors[pageIndex], pageIndex, query, selectedFolderId);
    } catch {
      if (request === noteRequestRef.current) setMessage("Could not load the latest version. Try again.");
    }
  }

  function keepMyVersion(id: string) {
    const failure = saveQueue.failure(id)?.reason;
    const draft = draftsRef.current.get(id);
    if (!failure?.conflict || !draft) return;
    const next = { ...draft, revision: failure.current.revision };
    const patch = { title: draft.title, body: draft.body ?? "" };
    draftsRef.current.set(id, next);
    deviceDrafts.queue(next, patch);
    saveQueue.retry(id, patch);
  }

  const adjustFolderCount = useCallback((folderId: string | null, delta: number) => {
    if (folderId === null) {
      setUnfiledCount((current) => Math.max(0, current + delta));
      return;
    }
    setFolders((current) => current.map((folder) =>
      folder.id === folderId
        ? { ...folder, noteCount: Math.max(0, folder.noteCount + delta) }
        : folder,
    ));
  }, []);

  const handleSelectFolder = useCallback((folderId: string | null | undefined) => {
    setSelectedFolderId(folderId);
    selectedFolderIdRef.current = folderId;
    if (query.trim()) {
      setQuery("");
      return;
    }
    void fetchNotesPage(undefined, 0, "", folderId, true);
  }, [fetchNotesPage, query]);

  const handleCreateFolder = useCallback(async (name: string) => {
    const result = await pageCache.mutate(() => createFolder(name));
    if (!result.ok) return result.error;
    setFolders((current) => [...current, result.data]
      .sort((a, b) => folderNameKey(a.name).localeCompare(folderNameKey(b.name))));
    handleSelectFolder(result.data.id);
    return null;
  }, [handleSelectFolder, pageCache]);

  const handleRenameFolder = useCallback(async (id: string, name: string) => {
    const result = await pageCache.mutate(() => renameFolder({ id, name }));
    if (!result.ok) return result.error;
    setFolders((current) => current
      .map((folder) => folder.id === id ? result.data : folder)
      .sort((a, b) => folderNameKey(a.name).localeCompare(folderNameKey(b.name))));
    setNotes((current) => current.map((note) => note.folderId === id ? { ...note, folderName: result.data.name } : note));
    setActiveNote((current) => current?.folderId === id ? { ...current, folderName: result.data.name } : current);
    return null;
  }, [pageCache]);

  const showCreatedNote = useCallback((note: NoteItem, refreshPage = true) => {
    if (refreshPage) {
      void fetchNotesPage(pageCursors[pageIndex], pageIndex, query, selectedFolderId, false, true);
    }
    noteRequestRef.current++;
    setActiveNote(note);
    setSelectedId(note.id);
    setCheckedDraftId(note.id);
    setSaveState("saved");
  }, [fetchNotesPage, pageCursors, pageIndex, query, selectedFolderId]);

  function handleOpenAiEdits(id: string, trigger: HTMLButtonElement | null) {
    if (activeNoteRef.current?.id !== id) return;
    overlayReturnFocusRef.current = trigger;
    saveQueue.flush(id);
    setAiEditsNoteId(id);
  }

  function applyUndoneNote(note: NoteItem) {
    pageCache.invalidate();
    if (draftsRef.current.has(note.id)) return;
    setNotes((current) => current.map((item) => item.id === note.id ? { ...note, body: null } : item));
    if (activeNoteRef.current?.id !== note.id) return;
    noteRequestRef.current++;
    activeNoteRef.current = note;
    setActiveNote(note);
    setEditorLoad((version) => version + 1);
    setSaveState("saved");
    setMessage(null);
  }
  const handleOpenToday = useCallback(async () => {
    if (createInFlightRef.current) return;
    createInFlightRef.current = true;
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const result = await pageCache.mutate(() => openToday(timeZone));
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const note = result.data;
      noteRequestRef.current++;
      setNoteErrorId(null);
      setMessage(null);
      setSaveState("saved");
      setActiveNote(draftsRef.current.get(note.id) ?? note);
      setSelectedId(note.id);
      handleSelectFolder(note.folderId);
    } catch (error) {
      console.error("openToday request failed:", error);
      setError("Could not open today’s note. Check your connection and try again.");
    } finally {
      createInFlightRef.current = false;
    }
  }, [handleSelectFolder, pageCache, setError]);

  const handleCreateNote = useCallback(() => {
    if (!navigator.onLine) {
      setError("Connect to the internet to create a note.");
      return;
    }
    if (createInFlightRef.current) return;
    createInFlightRef.current = true;
    const request = pageRequestRef.current;
    setSaveState("saving");
    setMessage(null);

    void (async () => {
      try {
        const folderId = typeof selectedFolderId === "string" ? selectedFolderId : null;
        const result = await pageCache.mutate(() => createNote({ title: "Untitled note", color: settings.accentColor, folderId }));
        if (!result.ok) {
          setError(result.error);
          return;
        }

        showCreatedNote(result.data, request === pageRequestRef.current);
        setAutoFocusTitleFor(result.data.id);
      } catch (error) {
        console.error("createNote request failed:", error);
        setError("Could not create note. Check your connection and try again.");
      } finally {
        createInFlightRef.current = false;
      }
    })();
  }, [pageCache, selectedFolderId, setError, settings.accentColor, showCreatedNote]);

  const handleDelete = useCallback(async (note: NoteItem) => {
    if (deletingRef.current) return;
    deletingRef.current = note.id;
    setDeletingId(note.id);
    setDeleteTarget(null);
    const settled = saveQueue.pause(note.id);
    try {
      if (settled) await settled;
      const active = activeNoteRef.current;
      const local = draftsRef.current.get(note.id);
      const latest = local ?? (active?.id === note.id ? active : note);
      const draft = typeof local?.body === "string" ? { title: local.title, body: local.body } : undefined;
      if (draft && draft.body.length > MAX_NOTE_BODY_LENGTH) {
        saveQueue.block(note.id, draft, { ok: false, error: NOTE_BODY_LIMIT_MESSAGE });
        return;
      }
      const result = await pageCache.mutate(() => deleteNote({ id: note.id, baseRevision: latest.revision, draft }));
      if (!result.ok) {
        if (result.conflict) {
          draftsRef.current.set(note.id, latest);
          saveQueue.block(note.id, {}, result);
        } else {
          setError(result.error);
        }
        return;
      }

      deviceDrafts.discard(note.id);
      saveQueue.cancel(note.id);
      const next = notesRef.current.filter((item) => item.id !== note.id);
      setNotes((current) => current.filter((item) => item.id !== note.id));
      setActiveNote((current) => current?.id === note.id ? null : current);
      setSelectedId((id) => id === note.id ? next[0]?.id ?? null : id);
      setTotalCount((count) => Math.max(0, count - 1));
      setAllNotesCount((count) => Math.max(0, count - 1));
      adjustFolderCount(note.folderId, -1);
      setSaveState("saved");
      setMessage(null);
      void fetchNotesPage(pageCursors[pageIndex], pageIndex, query, selectedFolderId);
    } catch {
      setError("Could not delete note. Check your connection and try again.");
    } finally {
      deletingRef.current = null;
      setDeletingId(null);
      saveQueue.resume(note.id);
    }
  }, [adjustFolderCount, deviceDrafts, fetchNotesPage, pageCache, pageCursors, pageIndex, query, saveQueue, selectedFolderId, setError]);

  const reorderEnabled = !query.trim() && !listLoading;

  const persistMove = useCallback(async (
    id: string,
    edge: NoteMove["edge"],
    anchorId?: string,
    boundaryCursor?: { cursor: string | undefined },
  ) => {
    if (!reorderEnabled || reorderInFlightRef.current || isTempNote(id) ||
        (anchorId && isTempNote(anchorId))) return;
    reorderInFlightRef.current = true;
    setReordering(true);
    setPageError(null);
    const request = pageRequestRef.current;

    try {
      if (boundaryCursor) {
        const adjacent = await loadNotesPage({ cursor: boundaryCursor.cursor, folderId: selectedFolderId });
        if (request !== pageRequestRef.current) return;
        if (!adjacent.ok) {
          setPageError(adjacent.error);
          return;
        }
        anchorId = (edge === "before" ? adjacent.data.items.at(-1) : adjacent.data.items[0])?.id;
      }

      if (!anchorId || anchorId === id) return;
      const input = { id, anchorId, edge };
      const result = await pageCache.mutate(() => moveNote(input));
      if (request !== pageRequestRef.current) return;
      if (!result.ok) {
        setPageError(result.error);
        return;
      }
      await fetchNotesPage(pageCursors[pageIndex], pageIndex, "", selectedFolderId, false, true);
    } catch (error) {
      console.error("moveNote request failed:", error);
      if (request === pageRequestRef.current) setPageError("Could not reorder notes. Try again.");
    } finally {
      reorderInFlightRef.current = false;
      setReordering(false);
    }
  }, [fetchNotesPage, pageCache, pageCursors, pageIndex, reorderEnabled, selectedFolderId]);

  const handleMove = useCallback((id: string, direction: -1 | 1) => {
    const current = notesRef.current;
    const index = current.findIndex((note) => note.id === id);
    if (index < 0) return;
    const edge = direction < 0 ? "before" : "after";
    const neighbour = current[index + direction];
    if (neighbour) {
      void persistMove(id, edge, neighbour.id);
    } else if (direction < 0 && pageIndex > 0) {
      void persistMove(id, edge, undefined, { cursor: pageCursors[pageIndex - 1] });
    } else if (direction > 0 && nextCursor) {
      void persistMove(id, edge, undefined, { cursor: nextCursor });
    }
  }, [nextCursor, pageCursors, pageIndex, persistMove]);

  const handleDropOnNote = useCallback((targetId: string) => {
    if (!draggingId) return;
    const edge = dropEdgeFor(notesRef.current, draggingId, targetId);
    setDraggingId(null);
    if (edge) void persistMove(draggingId, edge, targetId);
  }, [draggingId, persistMove]);

  const handleMoveNoteToFolder = useCallback(async (noteId: string, folderId: string | null) => {
    const local = activeNoteRef.current?.id === noteId
      ? activeNoteRef.current
      : notesRef.current.find((note) => note.id === noteId);
    if (!local || local.folderId === folderId) {
      setDraggingId(null);
      return;
    }

    const previousNotes = notesRef.current;
    const previousTotal = totalCount;
    const folderName = folderId ? foldersRef.current.find((folder) => folder.id === folderId)?.name ?? null : null;
    const moved = { ...local, folderId, folderName };
    const remainsVisible = folderMoveRemainsVisible(query, selectedFolderId, folderId);

    // Keep folder counts stable until the move succeeds, so moving the last
    // note does not unmount its editor while text is still being typed.
    setNotes((current) => {
      if (!remainsVisible) return current.filter((note) => note.id !== noteId);
      if (current.some((note) => note.id === noteId)) {
        return current.map((note) => note.id === noteId ? { ...note, folderId, folderName } : note);
      }
      return query.trim() === "" && current.length < pageSize
        ? sortNotes([...current, { ...moved, body: null }])
        : current;
    });
    if (!remainsVisible) setTotalCount((current) => Math.max(0, current - 1));
    setActiveNote((current) => current?.id === noteId ? { ...current, folderId, folderName } : current);
    setDraggingId(null);
    setSaveState("saving");

    try {
      const result = await pageCache.mutate(() => moveNoteToFolder({ noteId, folderId }));
      if (!result.ok) {
        setNotes(previousNotes);
        setActiveNote((current) => current?.id === noteId ? { ...current, folderId: local.folderId, folderName: local.folderName } : current);
        setTotalCount(previousTotal);
        setError(result.error);
        return;
      }
      setNotes((current) => current.map((note) => note.id === noteId
        ? { ...note, folderId: result.data.folderId, folderName: result.data.folderName, updatedAt: result.data.updatedAt }
        : note));
      // The request only changed location. Never restore the captured title/body
      // over edits made while awaiting its response.
      setActiveNote((current) => current?.id === noteId ? { ...current, folderId: result.data.folderId, folderName: result.data.folderName, updatedAt: result.data.updatedAt } : current);
      adjustFolderCount(local.folderId, -1);
      adjustFolderCount(folderId, 1);
      setSaveState("saved");
      setMessage(null);
      if (!remainsVisible) {
        if (activeNoteRef.current?.id === noteId && selectedFolderIdRef.current === selectedFolderId) handleSelectFolder(folderId);
        else void fetchNotesPage(pageCursors[pageIndex], pageIndex, query, selectedFolderIdRef.current);
      }
    } catch (error) {
      console.error("moveNoteToFolder request failed:", error);
      setNotes(previousNotes);
      setActiveNote((current) => current?.id === noteId ? { ...current, folderId: local.folderId, folderName: local.folderName } : current);
      setTotalCount(previousTotal);
      setError("Could not move note. Check your connection and try again.");
    }
  }, [adjustFolderCount, fetchNotesPage, handleSelectFolder, pageCache, pageCursors, pageIndex, pageSize, query, selectedFolderId, setError, totalCount]);

  const handleDropOnFolder = useCallback((folderId: string | null) => {
    if (!draggingId) return;
    void handleMoveNoteToFolder(draggingId, folderId);
  }, [draggingId, handleMoveNoteToFolder]);

  const handleDeleteFolder = useCallback((folder: FolderItem) => {
    setFolderDeleteTarget(null);
    setSaveState("saving");
    startTransition(async () => {
      const result = await pageCache.mutate(() => deleteFolder(folder.id));
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setFolders((current) => current.filter((item) => item.id !== folder.id));
      setUnfiledCount((current) => current + result.data.movedNoteCount);
      setNotes((current) => current.map((note) => note.folderId === folder.id
        ? { ...note, folderId: null, folderName: null }
        : note));
      setActiveNote((current) => current?.folderId === folder.id
        ? { ...current, folderId: null, folderName: null }
        : current);
      if (selectedFolderId === folder.id || (selectedFolderId === undefined && foldersRef.current.length === 1)) {
        handleSelectFolder(null);
      }
      setSaveState("saved");
      setMessage(null);
    });
  }, [handleSelectFolder, pageCache, selectedFolderId, setError, startTransition]);

  const patchSettings = useCallback(
    (patch: Partial<NotesSettings>) => {
      const version = ++settingsSaveVersionRef.current;
      setSettings((current) => ({ ...current, ...patch }));
      setSaveState("saving");
      startTransition(async () => {
        const result = await updateSettings(patch);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        if (version === settingsSaveVersionRef.current) {
          setSettings((current) => ({ ...current, ...result.data, dailyNoteTemplate: current.dailyNoteTemplate, ...patch }));
          setSaveState("saved");
          setMessage(null);
        }
      });
    },
    [setError, startTransition]
  );

  const actionsInside = desktopActionsInside && Boolean(selectedNote);

  const noteMenuActions = {
    onFoldAll: selectedNote && !noteLoading ? (collapse: boolean) => foldRef.current?.(collapse) : undefined,
    onCopy: selectedNote ? () => copyRef.current?.() : undefined,
    onDelete: (note: NoteItem) => {
      const options = Array.from(mainShellRef.current?.querySelectorAll<HTMLElement>('[aria-label="Note options"]') ?? []);
      overlayReturnFocusRef.current = options.find((button) => button.checkVisibility({ visibilityProperty: true })) ?? null;
      setDeleteTarget(note);
    },
  };

  return (
    <main
      className={cn(
        "notes-root relative overflow-hidden text-foreground",
        !settings.glassEnabled && "notes-no-glass"
      )}
      onKeyDown={(event) => {
        if (event.defaultPrevented || event.nativeEvent.isComposing || event.repeat ||
          !(event.ctrlKey || event.metaKey) || !event.altKey || event.shiftKey ||
          (event.target as HTMLElement).closest('[role="dialog"], [role="menu"]')) return;

        if (event.code === "KeyN") {
          event.preventDefault();
          handleCreateNote();
        } else if (event.code === "KeyF") {
          event.preventDefault();
          const navigation = editorPanelRef.current?.querySelector<HTMLElement>('[aria-label="Open OpenOutline navigation"]');
          if (navigation?.offsetParent) {
            overlayReturnFocusRef.current = navigation;
            setFocusMobileSearch(true);
            setMobileSidebarOpen(true);
          } else {
            const sidebar = mainShellRef.current?.querySelector("aside");
            if (sidebarCollapsed) sidebar?.querySelector<HTMLButtonElement>('[aria-label="Search notes"]')?.click();
            else sidebar?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
          }
        }
      }}
      data-accent={settings.accentColor}
    >
      <Background theme={settings.accentColor} wallpaperImage={wallpaperImage} />

      <div
        ref={mainShellRef}
        className={cn(
          "notes-main-shell relative z-10 grid h-full min-h-0 md:transition-[grid-template-columns] md:duration-[180ms] md:ease-[ease]",
          mobileSidebarOpen && "notes-mobile-sidebar-open",
          sidebarCollapsed
            ? "md:grid-cols-[74px_minmax(0,1fr)]"
            : "md:grid-cols-[304px_minmax(0,1fr)]"
        )}
      >
        <aside className="hidden min-h-0 md:flex">
          <NotesSidebar
            folders={folders}
            allNotesCount={allNotesCount}
            unfiledCount={unfiledCount}
            selectedFolderId={selectedFolderId}
            notes={notes}
            totalCount={totalCount}
            pageIndex={pageIndex}
            selectedId={selectedId}
            query={query}
            loading={listLoading}
            error={pageError}
            hasPrevious={pageIndex > 0}
            hasNext={Boolean(nextCursor)}
            reorderEnabled={reorderEnabled}
            reordering={reordering}
            glass={settings.glassEnabled}
            collapsed={sidebarCollapsed}
            onQueryChange={setQuery}
            onOpenNote={openSwitcher}
            onSelect={handleSelectNote}
            onPreviousPage={showPreviousPage}
            onNextPage={showNextPage}
            onOpenToday={() => void handleOpenToday()}
            onCreate={handleCreateNote}
            onCreateFolder={handleCreateFolder}
            onRenameFolder={handleRenameFolder}
            onDeleteFolderRequest={(folder) => { rememberOverlayTrigger(); setFolderDeleteTarget(folder); }}
            onSelectFolder={handleSelectFolder}
            onMove={handleMove}
            draggingId={draggingId}
            onDragStart={setDraggingId}
            onDropOnNote={handleDropOnNote}
            onDropOnFolder={handleDropOnFolder}
            onOpenSettings={() => { rememberOverlayTrigger(); setSettingsOpen(true); }}
            onToggleCollapsed={() => setSidebarCollapsed((current) => !current)}
          />
        </aside>

        <section
          ref={editorPanelRef}
          inert={Boolean(deletingId && deletingId === selectedId)}
          className={cn(
            "animate-surface-in flex min-h-0 w-full max-w-4xl justify-self-center flex-col overflow-hidden",
            !selectedFolderIsEmpty && "notes-panel notes-editor-panel",
          )}
        >
          <MobileTopBar
            onOpenAiEdits={noteLoading ? undefined : handleOpenAiEdits}
            {...noteMenuActions}
            selectedNote={selectedNote}
            onDownload={noteLoading ? undefined : downloadNote}
            folders={folders}
            saveState={noteSaveState}
            onOpenSidebar={(event) => {
              overlayReturnFocusRef.current = event.currentTarget;
              setFocusMobileSearch(false);
              setMobileSidebarOpen(true);
            }}
            onOpenAppearance={handleOpenAppearance}
            onMoveToFolder={handleMoveNoteToFolder}
          />
          {(offline || draftStorageUnavailable) && (
            <p role="status" className="shrink-0 border-b border-border bg-muted px-4 py-2 text-sm md:px-5">
              {draftStorageUnavailable ? "Local draft storage is unavailable. Keep this tab open until your changes save."
                : "Offline. Changes are saved on this device."}
            </p>
          )}
          {selectedNote && saveFailure?.conflict && (
            <SaveConflictBanner
              key={selectedNote.id}
              title={selectedNote.title}
              body={selectedNote.body ?? ""}
              loadError={message}
              onLoad={() => { void loadLatestNote(selectedNote.id); }}
              onKeep={() => keepMyVersion(selectedNote.id)}
            />
          )}
          <Editor
            onOpenAiEdits={noteLoading ? undefined : handleOpenAiEdits}
            downloadRef={downloadRef}
            copyRef={copyRef}
            key={`${selectedNote?.id ?? "empty"}-${editorLoad}`}
            foldRef={foldRef}
            searchQuery={query}
            note={selectedNote}
            loading={noteLoading}
            saveState={noteSaveState}
            message={saveFailure && !saveFailure.conflict ? saveFailure.error : message}
            autoFocusTitleFor={mobileSidebarOpen ? null : autoFocusTitleFor}
            onChange={patchNote}
            onFlush={saveQueue.flush}
            onCreate={handleCreateNote}
            createFolderName={folders.find((folder) => folder.id === selectedFolderId)?.name}
            onDeleteRequest={noteMenuActions.onDelete}
            onRetry={saveFailure && !saveFailure.conflict && selectedId ? () => {
              saveQueue.retry(selectedId);
            } : undefined}
            onTitleFocused={() => setAutoFocusTitleFor(null)}
            onOpenAppearance={handleOpenAppearance}
            folders={folders}
            onMoveToFolder={handleMoveNoteToFolder}
            desktopActionsInside={actionsInside}
            publicUrl={publicUrl}
            backlinksRefresh={backlinksRefresh}
          />
        </section>

        <div
          ref={floatingActionsRef}
          aria-hidden={actionsInside ? true : undefined}
          className={cn("absolute right-4 top-4 z-20 hidden md:block", actionsInside && "invisible")}
        >
          <DesktopNoteActions
            {...noteMenuActions}
            onOpenAiEdits={noteLoading ? undefined : handleOpenAiEdits}
            saveState={noteSaveState}
            showSaveStatus={Boolean(selectedNote)}
            note={selectedNote}
            onDownload={noteLoading ? undefined : downloadNote}
            folders={folders}
            onOpenAppearance={handleOpenAppearance}
            onMoveToFolder={handleMoveNoteToFolder}
          />
        </div>
      </div>

      {mobileSidebarOpen && (
        <MobileOverlay focusSearch={focusMobileSearch} onClose={() => {
          setMobileSidebarOpen(false);
          if (!settingsOpen && !folderDeleteTarget && !autoFocusTitleFor) {
            requestAnimationFrame(() => {
              if (document.activeElement?.getAttribute("aria-label") !== "Note title") {
                overlayReturnFocusRef.current?.focus({ preventScroll: true });
              }
            });
          }
        }}>
          {(requestClose) => (
           <NotesSidebar
             folders={folders}
             allNotesCount={allNotesCount}
             unfiledCount={unfiledCount}
             selectedFolderId={selectedFolderId}
             notes={notes}
              totalCount={totalCount}
              pageIndex={pageIndex}
              selectedId={selectedId}
              query={query}
              loading={listLoading}
              error={pageError}
              hasPrevious={pageIndex > 0}
              hasNext={Boolean(nextCursor)}
              reorderEnabled={reorderEnabled}
              reordering={reordering}
              glass={settings.glassEnabled}
              collapsed={false}
              onQueryChange={setQuery}
              onOpenNote={openSwitcher}
              onSelect={(id) => {
                handleSelectNote(id);
                requestClose();
              }}
              onPreviousPage={showPreviousPage}
              onNextPage={showNextPage}
              onOpenToday={() => {
                requestClose();
                void handleOpenToday();
              }}
              onCreate={() => {
                handleCreateNote();
                requestClose();
              }}
              onCreateFolder={handleCreateFolder}
              onRenameFolder={handleRenameFolder}
              onDeleteFolderRequest={(folder) => {
                rememberOverlayTrigger();
                requestClose();
                setFolderDeleteTarget(folder);
              }}
              onSelectFolder={handleSelectFolder}
              onMove={handleMove}
              draggingId={draggingId}
              onDragStart={setDraggingId}
              onDropOnNote={handleDropOnNote}
              onDropOnFolder={handleDropOnFolder}
              onOpenSettings={() => {
                rememberOverlayTrigger();
                requestClose();
                setSettingsOpen(true);
              }}
            />
          )}
        </MobileOverlay>
      )}

      {switcherOpen && (
        <NoteSwitcher
          storageKey={recentStorageKey}
          onClose={() => setSwitcherOpen(false)}
          returnFocus={() => {
            const trigger = switcherTriggerRef.current;
            if (trigger?.isConnected) trigger.focus();
          }}
          onSelect={(note) => {
            setSwitcherOpen(false);
            if (mobileSidebarOpen) {
              setMobileSidebarOpen(false);
              restoreOverlayTrigger();
            }
            if (note.folderId !== selectedFolderId || query) handleSelectFolder(note.folderId);
            handleSelectNote(note.id);
          }}
        />
      )}

      {settingsOpen && (
        <SettingsMenu
          name={name}
          email={email}
          accountUrl={accountUrl}
          folders={folders}
          selectedFolderId={selectedFolderId ?? null}
          dailyNoteTemplate={settings.dailyNoteTemplate}
          onTemplateSaved={(dailyNoteTemplate) => setSettings((current) => ({ ...current, dailyNoteTemplate }))}
          onRestore={() => {
            pageCache.invalidate();
            setBacklinksRefresh((current) => current + 1);
            void fetchNotesPage(pageCursors[pageIndex], pageIndex, query, selectedFolderId);
          }}
          onBackupRestore={(restoredSettings) => {
            setSettings(restoredSettings);
            pageCache.invalidate();
            setBacklinksRefresh((current) => current + 1);
            void fetchNotesPage(undefined, 0, query, selectedFolderId, true);
          }}
          onClose={() => { setSettingsOpen(false); restoreOverlayTrigger(); }}
        />
      )}

      <AppearancePicker
        settings={settings}
        open={appearanceOpen}
        onOpenChange={(open) => { setAppearanceOpen(open); if (!open) restoreOverlayTrigger(); }}
        onPatch={patchSettings}
        anchor={appearanceAnchor}
      />

      {aiEditsNoteId && (
        <AiEditsDialog
          key={aiEditsNoteId}
          noteId={aiEditsNoteId}
          hasDraft={noteSaveStatuses.has(aiEditsNoteId)}
          canUndo={() => activeNoteRef.current?.id === aiEditsNoteId && !draftsRef.current.has(aiEditsNoteId)}
          onUndo={applyUndoneNote}
          onCopy={(note) => {
            pageCache.invalidate();
            showCreatedNote(note);
            setAiEditsNoteId(null);
          }}
          onClose={() => setAiEditsNoteId(null)}
          onRestoreFocus={restoreNoteOptionsFocus}
        />
      )}
      {deleteTarget && (
        <ConfirmDeleteDialog
          note={deleteTarget}
          onCancel={() => { setDeleteTarget(null); restoreOverlayTrigger(); }}
          onConfirm={async () => { await handleDelete(deleteTarget); restoreOverlayTrigger(); }}
        />
      )}

      {folderDeleteTarget && (
        <ConfirmDeleteFolderDialog
          folder={folderDeleteTarget}
          onCancel={() => { setFolderDeleteTarget(null); restoreOverlayTrigger(); }}
          onConfirm={() => { handleDeleteFolder(folderDeleteTarget); restoreOverlayTrigger(); }}
        />
      )}
    </main>
  );
}
