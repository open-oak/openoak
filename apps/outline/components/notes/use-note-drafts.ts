"use client";

import { useEffect, useMemo, useState } from "react";
import { findDeletedDraftOwners } from "@/app/actions";
import { createNoteDraftStore, unacknowledgedPatch, type NoteDraft } from "@/lib/note-draft-store";
import type { SavePatch } from "@/lib/notes-view";
import type { NoteItem } from "@/lib/types";

function randomId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (word) => word.toString(16).padStart(8, "0")).join("");
}

export function useNoteDrafts(ownerId: string, receipt: string) {
  const [unavailable, setUnavailable] = useState(false);
  const drafts = useMemo(() => {
    const store = createNoteDraftStore();
    const records = new Map<string, NoteDraft>();
    const owner = { ownerId, receipt };
    let writerId: string;

    async function access<T>(operation: () => Promise<T>) {
      try {
        return await operation();
      } catch {
        setUnavailable(true);
      }
    }

    function replace(id: string, next?: NoteDraft) {
      const previous = records.get(id);
      if (next) records.set(id, next);
      else records.delete(id);
      if (previous || next) void access(() => store.replace(owner, previous, next));
    }

    function record(note: NoteItem, patch: SavePatch) {
      try {
        writerId ??= randomId();
        replace(note.id, {
          ownerId, noteId: note.id, baseRevision: note.revision, writerId,
          version: randomId(), updatedAt: Date.now(),
          patch, title: note.title, body: note.body ?? "",
        });
      } catch {
        setUnavailable(true);
      }
    }

    return {
      read: (id: string) => access(() => store.readNote(ownerId, id)),
      restore: (draft: NoteDraft) => records.set(draft.noteId, draft),
      queue(note: NoteItem, patch: SavePatch) {
        record(note, { ...records.get(note.id)?.patch, ...patch });
      },
      acknowledge(sent: SavePatch, note: NoteItem) {
        const previous = records.get(note.id);
        if (!previous) return;
        const remaining = unacknowledgedPatch(previous.patch, sent);
        if (Object.keys(remaining).length) record(note, remaining);
        else replace(note.id);
      },
      discard: (id: string) => replace(id),
      async removeDeletedOwners() {
        const owners = (await access(store.listOwners))?.filter((item) => item.ownerId !== ownerId);
        if (!owners?.length || !navigator.onLine) return;
        try {
          for (let offset = 0; offset < owners.length; offset += 100) {
            const deleted = await findDeletedDraftOwners(owners.slice(offset, offset + 100));
            if (deleted.length) await access(() => store.removeOwners(deleted));
          }
        } catch {
          // A failed check is not proof of deletion. Try again on reconnect or sign-in.
        }
      },
    };
  }, [ownerId, receipt]);

  useEffect(() => {
    void drafts.removeDeletedOwners();
    const onOnline = () => { void drafts.removeDeletedOwners(); };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [drafts]);

  return { drafts, unavailable };
}
