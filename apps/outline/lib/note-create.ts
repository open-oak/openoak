import type { Prisma } from "../generated/prisma/client";
import { replaceNoteLinks } from "./note-links";
import { firstAppendRank } from "./note-order";
import { cleanNoteTitle } from "./note-validation";

/** Create an owned note with a validated body. The caller must hold the owner order lock. */
export async function createOwnedNote(
  db: Prisma.TransactionClient,
  ownerId: string,
  input: { title: string; body: string; color: string; folderId: string | null; dailyDate?: Date },
) {
  const note = await db.note.create({
    data: {
      ...input,
      ownerId,
      title: cleanNoteTitle(input.title),
      sortOrder: await firstAppendRank(db, ownerId),
    },
    include: { folder: { select: { id: true, name: true } } },
  });
  await replaceNoteLinks(db, note);
  return note;
}
