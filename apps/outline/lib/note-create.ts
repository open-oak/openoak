import type { Prisma } from "../generated/prisma/client";
import { cleanNoteTitle, MAX_NOTE_SORT_ORDER } from "./note-validation";

/** Create an owned note from a validated body or a trusted stored snapshot. */
export async function createOwnedNote(
  db: Prisma.TransactionClient,
  ownerId: string,
  input: { title: string; body: string; color: string; folderId: string | null },
) {
  const maxSort = await db.note.aggregate({ where: { ownerId }, _max: { sortOrder: true } });
  return db.note.create({
    data: {
      ...input,
      ownerId,
      title: cleanNoteTitle(input.title),
      sortOrder: Math.min((maxSort._max.sortOrder ?? -1) + 1, MAX_NOTE_SORT_ORDER),
    },
    include: { folder: { select: { id: true, name: true } } },
  });
}
