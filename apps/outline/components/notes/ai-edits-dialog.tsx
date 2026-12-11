"use client";

import { useEffect, useRef, useState } from "react";
import { copyEarlierNoteVersion, loadNoteEdits, undoNoteEdit } from "@/app/note-edit-actions";
import { Button } from "@openoak/shared/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@openoak/shared/ui/dialog";
import type { NoteItem } from "@/lib/types";

type Activity = Extract<Awaited<ReturnType<typeof loadNoteEdits>>, { ok: true }>["data"];

const toolLabels: Record<string, string> = {
  outline_append_to_note: "Append to note",
  outline_insert_under_heading: "Insert under heading",
  outline_set_checklist_item: "Set checklist item",
  outline_create_note: "Create note",
  outline_undo_edit: "Undo edit",
};

export function AiEditsDialog({
  noteId,
  hasDraft,
  canUndo,
  onUndo,
  onCopy,
  onClose,
  onRestoreFocus,
}: {
  noteId: string;
  hasDraft: boolean;
  canUndo: () => boolean;
  onUndo: (note: NoteItem) => void;
  onCopy: (note: NoteItem) => void;
  onClose: () => void;
  onRestoreFocus: () => void;
}) {
  const [activity, setActivity] = useState<Activity>();
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [staleId, setStaleId] = useState<string>();
  const [pending, setPending] = useState<"load" | "write" | null>("load");
  const busy = pending !== null;
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let cancelled = false;
    loadNoteEdits(noteId).then((result) => {
      if (cancelled) return;
      if (result.ok) setActivity(result.data);
      else setError(result.error);
    }).catch(() => {
      if (!cancelled) setError("Could not load AI edits.");
    }).finally(() => {
      if (!cancelled) setPending(null);
    });
    return () => { cancelled = true; };
  }, [noteId]);

  async function loadMore(cursor: string) {
    setPending("load");
    setError("");
    try {
      const result = await loadNoteEdits(noteId, cursor);
      if (result.ok) {
        setActivity((current) => ({ ...result.data, items: [...(current?.items ?? []), ...result.data.items] }));
      } else {
        setError(result.error);
      }
    } catch {
      setError("Could not load more AI edits.");
    } finally {
      setPending(null);
    }
  }

  async function undo(receiptId: string) {
    if (!canUndo()) {
      setError("Save your changes before undoing an AI edit.");
      return;
    }
    setPending("write");
    setError("");
    setStatus("");
    try {
      const result = await undoNoteEdit(receiptId);
      if (!result.ok) {
        if ("stale" in result) setStaleId(receiptId);
        else setError(result.error);
        return;
      }
      onUndo(result.data);
      setStatus("AI edit undone.");
      setActivity((current) => current && { ...current, revision: result.data.revision });
      titleRef.current?.focus();
      const page = await loadNoteEdits(noteId);
      if (page.ok) setActivity(page.data);
      else setError(page.error);
    } catch {
      setError("Could not complete the request. Reopen AI edits to check the latest activity.");
    } finally {
      setPending(null);
    }
  }

  async function openCopy(receiptId: string) {
    setPending("write");
    setError("");
    try {
      const result = await copyEarlierNoteVersion(receiptId);
      if (result.ok) onCopy(result.data);
      else setError(result.error);
    } catch {
      setError("Could not open the earlier version as a copy.");
    } finally {
      setPending(null);
    }
  }

  const nextCursor = activity?.nextCursor;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && pending !== "write") onClose(); }}>
      <DialogContent
        className="max-h-[85dvh] grid-rows-[auto_auto_minmax(0,1fr)_auto] sm:max-w-lg"
        showCloseButton={false}
        onOpenAutoFocus={(event) => { event.preventDefault(); titleRef.current?.focus(); }}
        onCloseAutoFocus={(event) => { event.preventDefault(); onRestoreFocus(); }}
      >
        <DialogTitle ref={titleRef} tabIndex={-1} className="outline-none">AI edits</DialogTitle>
        <DialogDescription>Review edits and restore earlier note text.</DialogDescription>
        <div className="min-h-0 overflow-y-auto" aria-busy={busy}>
          {!activity && busy && <p role="status">Loading AI edits…</p>}
          {activity?.items.length === 0 && <p>No AI edits yet.</p>}
          {status && <p role="status" className="mb-2">{status}</p>}
          {error && <p role="alert" className="mb-2">{error}</p>}
          {hasDraft && <p className="mb-2">Save your changes before undoing an AI edit.</p>}
          {activity && (
            <ul className="divide-y divide-border">
              {activity.items.map((edit) => {
                const stale = edit.id === staleId || activity.revision !== edit.revision;
                return (
                  <li key={edit.id} className="space-y-1 py-3 wrap-anywhere">
                    <div className="flex flex-wrap justify-between gap-x-3">
                      <span className="font-medium">{edit.connectionName}</span>
                      <time className="text-muted-foreground" dateTime={edit.appliedAt}>
                        {new Date(edit.appliedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                      </time>
                    </div>
                    <p className="text-muted-foreground">{toolLabels[edit.tool] ?? edit.tool}</p>
                    <p>{edit.summary}</p>
                    {edit.hasEarlierVersion && (
                      stale ? (
                        <>
                          <p role={edit.id === staleId ? "status" : undefined} className="pt-1 text-muted-foreground">
                            This note changed after the AI edit.
                          </p>
                          <Button variant="outline" type="button" disabled={busy} onClick={() => void openCopy(edit.id)}>
                            Open earlier version as a copy
                          </Button>
                        </>
                      ) : (
                        <Button variant="outline" type="button" disabled={busy || hasDraft} onClick={() => void undo(edit.id)}>
                          Undo
                        </Button>
                      )
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {nextCursor && (
            <Button type="button" variant="outline" disabled={busy} onClick={() => void loadMore(nextCursor)}>
              Load more
            </Button>
          )}
        </div>
        <div className="flex justify-end">
          <Button type="button" variant="outline" disabled={pending === "write"} onClick={onClose}>Close</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
