import type { Prisma } from "../generated/prisma/client";
import { replaceNoteLinks } from "./note-links";
import { cleanNoteTitle, MAX_NOTE_SORT_ORDER } from "./note-validation";

/** Create an owned note from a validated body or a trusted stored snapshot. */
export async function createOwnedNote(
  db: Prisma.TransactionClient,
  ownerId: string,
  input: { title: string; body: string; color: string; folderId: string | null; dailyDate?: Date },
) {
  const maxSort = await db.note.aggregate({ where: { ownerId }, _max: { sortOrder: true } });
  const note = await db.note.create({
    data: {
      ...input,
      ownerId,
      title: cleanNoteTitle(input.title),
      sortOrder: Math.min((maxSort._max.sortOrder ?? -1) + 1, MAX_NOTE_SORT_ORDER),
    },
    include: { folder: { select: { id: true, name: true } } },
  });
  await replaceNoteLinks(db, note);
  return note;
}
