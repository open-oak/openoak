"use client";

import { ConfirmDialog } from "@openoak/shared/chrome/confirm-dialog";
import type { FolderItem } from "@/lib/types";

export function ConfirmDeleteFolderDialog({ folder, onCancel, onConfirm }: { folder: FolderItem; onCancel: () => void; onConfirm: () => void }) {
  const noteLabel = `${folder.noteCount} ${folder.noteCount === 1 ? "note" : "notes"}`;
  return (
    <ConfirmDialog
      open
      title="Delete folder?"
      description={`“${folder.name}” will be deleted. Its ${noteLabel} will move to Unsorted notes and stay safe.`}
      confirmLabel="Delete folder"
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
}
