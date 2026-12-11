"use client";

import { useEffect, useId, useRef, useState } from "react";
import { loadNoteSwitchOptions } from "@/app/actions";
import { Dialog, DialogContent, DialogTitle } from "@openoak/shared/ui/dialog";
import { MAX_NOTE_SEARCH_LENGTH } from "@/lib/note-pagination";
import { displayTitle } from "@/lib/notes-view";
import type { NoteSwitchOption } from "@/lib/types";
import { cn } from "@openoak/shared/lib/utils";

export function readRecentNotes(storageKey: string): string[] {
  try {
    const ids: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string").slice(0, 12) : [];
  } catch {
    return [];
  }
}

export function recordRecentNote(storageKey: string, id: string) {
  try {
    const ids = readRecentNotes(storageKey).filter((recentId) => recentId !== id);
    window.localStorage.setItem(storageKey, JSON.stringify([id, ...ids].slice(0, 12)));
  } catch {
    // The switcher can use recently updated notes if storage is unavailable.
  }
}

export function NoteSwitcher({
  storageKey,
  returnFocus,
  onClose,
  onSelect,
}: {
  storageKey: string;
  returnFocus: () => void;
  onClose: () => void;
  onSelect: (note: NoteSwitchOption) => void;
}) {
  const [query, setQuery] = useState("");
  const [response, setResponse] = useState<{ query: string; options: NoteSwitchOption[]; error?: string }>();
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const search = query.trim();
  const current = response?.query === search ? response : undefined;
  const options = current?.options ?? [];
  const active = options[index];
  const optionId = (id: string) => `${listId}-${id}`;

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const result = await loadNoteSwitchOptions({
          query: search,
          recentIds: search ? undefined : readRecentNotes(storageKey),
        });
        if (cancelled) return;
        setIndex(0);
        setResponse(result.ok
          ? { query: search, options: result.data }
          : { query: search, options: [], error: result.error });
      } catch {
        if (!cancelled) setResponse({ query: search, options: [], error: "Could not load notes." });
      }
    }, search ? 150 : 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search, storageKey]);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [active?.id]);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        className="top-[min(32dvh,15rem)] translate-y-0 -mt-24 gap-3 shadow-xl sm:max-w-md"
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus();
        }}
      >
        <DialogTitle>Open note</DialogTitle>
        <input
          ref={inputRef}
          role="combobox"
          aria-label="Note title"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={active ? optionId(active.id) : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          placeholder="Search by title"
          maxLength={MAX_NOTE_SEARCH_LENGTH}
          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
          value={query}
          onChange={(event) => {
            if (event.target.value.trim() !== search) {
              setResponse(undefined);
              setIndex(0);
            }
            setQuery(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || !options.length) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const step = event.key === "ArrowDown" ? 1 : -1;
              setIndex((value) => (value + step + options.length) % options.length);
            } else if (event.key === "Enter" && active) {
              event.preventDefault();
              onSelect(active);
            }
          }}
        />
        <div className="min-w-0">
          {!search && options.length > 0 && (
            <p className="px-2 pb-1 text-xs text-muted-foreground">Recent notes</p>
          )}
          <div
            role="listbox"
            id={listId}
            aria-label={search ? "Matching notes" : "Recent notes"}
            aria-busy={!current}
            className="max-h-[min(40dvh,18rem)] overflow-y-auto overscroll-contain"
          >
            {options.map((note) => (
              <div
                key={note.id}
                id={optionId(note.id)}
                ref={note.id === active?.id ? activeRef : undefined}
                role="option"
                aria-selected={note.id === active?.id}
                className={cn(
                  "cursor-pointer rounded-lg px-2 py-2 hover:bg-muted/70",
                  note.id === active?.id && "bg-accent text-accent-foreground",
                )}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onSelect(note)}
              >
                <div className="truncate font-medium">{displayTitle(note)}</div>
                {note.folderName && <div className="truncate text-xs text-muted-foreground">{note.folderName}</div>}
              </div>
            ))}
          </div>
          {!options.length && (
            <p role="status" className="px-2 py-1 text-sm text-muted-foreground">
              {!current ? "Loading notes…" : current.error ?? (search ? "No matching titles." : "No recent notes.")}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
