import type { Prisma } from "../generated/prisma/client";
import { replaceNoteLinks } from "./note-links";
import { firstAppendRank, lockNoteOrder } from "./note-order";
import { nextNoteTimestamp } from "./note-write";

export async function restoreTrashedNote(tx: Prisma.TransactionClient, ownerId: string, trashId: string) {
  await lockNoteOrder(tx, ownerId);
  const note = await tx.noteTrash.findFirst({ where: { id: trashId, ownerId } });
  if (!note) throw new Error("This deleted note is unavailable.");
  const { id, noteId, ...snapshot } = note;
  delete (snapshot as Partial<typeof snapshot>).deletedAt;
  const restored = await tx.note.create({
    data: {
      ...snapshot,
      id: noteId,
      revision: note.revision + 1,
      sortOrder: await firstAppendRank(tx, ownerId),
      updatedAt: nextNoteTimestamp(note.updatedAt),
    },
  });
  await replaceNoteLinks(tx, restored);
  await tx.noteTrash.delete({ where: { id } });
  return restored;
}
