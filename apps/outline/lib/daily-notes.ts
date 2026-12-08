import { Prisma } from "../generated/prisma/client";
import { dailyNoteTitle } from "./daily-date";
import { folderNameKey } from "./folder-validation";
import { lockNoteOrder } from "./note-order";
import { createOwnedNote } from "./note-create";
import { prepareNoteBody } from "./note-write";
import { prisma } from "./prisma";

const FOLDER_NAME = "Daily notes";
const include = { folder: { select: { id: true, name: true } } } as const;

export async function openDailyNote(ownerId: string, dailyDate: Date, create = false) {
  const where = { ownerId_dailyDate: { ownerId, dailyDate } };

  // A read uses one snapshot. A create holds the owner lock shared by Trash
  // moves, restores, and rank writers.
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        if (create) await lockNoteOrder(tx, ownerId);
        const note = await tx.note.findUnique({ where, include });
        if (note) return { status: "found", note } as const;
        const trashed = await tx.noteTrash.findUnique({ where, select: { id: true } });
        if (trashed) return { status: "trashed" } as const;
        if (!create) return { status: "not_found" } as const;

        const profile = await tx.notesProfile.upsert({
          where: { id: ownerId }, create: { id: ownerId }, update: {},
          select: { dailyNoteTemplate: true, accentColor: true },
        });
        const nameKey = folderNameKey(FOLDER_NAME);
        const folder = await tx.folder.upsert({
          where: { ownerId_nameKey: { ownerId, nameKey } },
          create: { name: FOLDER_NAME, nameKey, ownerId },
          update: {},
          select: { id: true },
        });
        const created = await createOwnedNote(tx, ownerId, {
          dailyDate,
          folderId: folder.id,
          title: dailyNoteTitle(dailyDate),
          body: await prepareNoteBody(profile.dailyNoteTemplate),
          color: profile.accentColor,
        });
        return { status: "found", note: created } as const;
      }, { isolationLevel: create ? "ReadCommitted" : "RepeatableRead" });
    } catch (error) {
      // A concurrent request can win the note, folder, or profile insert.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError)
        || !["P2002", "P2034"].includes(error.code) || attempt >= 4) throw error;
    }
  }
}
