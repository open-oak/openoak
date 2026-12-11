"use client";

import { ConfirmDialog } from "@openoak/shared/chrome/confirm-dialog";
import { displayTitle } from "@/lib/notes-view";
import type { NoteItem } from "@/lib/types";

export function ConfirmDeleteDialog({ note, onCancel, onConfirm }: { note: NoteItem; onCancel: () => void; onConfirm: () => void }) {
  return (
    <ConfirmDialog
      open
      title="Delete note?"
      description={`“${displayTitle(note)}” will move to Deleted notes. You can restore it from Settings.`}
      confirmLabel="Delete"
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}
